"""Check explicit statistical statements against typed facts, not a number whitelist.

This is a narrow Chinese assertion checker, not a general language fact verifier.
Ordinary expressions such as 每一题 / 一票难分 are not statistical assertions.
"""

import re
import unicodedata

NUMBER = r"(?:-?\d+(?:\.\d+)?|负?[零〇一二两三四五六七八九十百千万]+)"
DIGITS = dict(zip("零〇一二两三四五六七八九", [0, 0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9]))


def number(value):
    if re.fullmatch(r"-?\d+(?:\.\d+)?", value):
        return float(value)
    if value.startswith("负"):
        return -number(value[1:])
    total = section = digit = 0
    for char in value:
        if char in DIGITS:
            digit = DIGITS[char]
        elif char == "万":
            total += (section + digit) * 10000
            section = digit = 0
        else:
            section += (digit or 1) * {"十": 10, "百": 100, "千": 1000}[char]
            digit = 0
    return total + section + digit


def normalize(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


class ClaimMismatch(ValueError):
    """Safe diagnostic code; never includes player names or generated prose."""


class StatisticalClaims:
    def __init__(self, facts):
        self.facts = facts
        self.people = {p.participant_id: p for p in facts.participants}
        self.questions = {q["question_id"]: q for q in facts.question_results}
        self.evidence = {e.id: e for e in facts.evidence}

    def context(self, original, refs, pid):
        text = normalize(original)
        explicit = {
            qid for qid, q in self.questions.items() if normalize(q["question"]) in text
        }
        for match in re.finditer(rf"第({NUMBER})(?:道)?题", text):
            index = number(match[1])
            if (
                not float(index).is_integer()
                or not 1 <= index <= self.facts.question_count
            ):
                raise ClaimMismatch("invalid_question_ordinal")
            explicit.add(self.facts.question_results[int(index) - 1]["question_id"])
        referenced = set()
        for rid in refs:
            e = self.evidence[rid]
            if e.question_id:
                referenced.add(e.question_id)
            else:
                # Old saved facts have no question_id; only recover the link,
                # never read quantities from the evidence's free-text wording.
                referenced.update(
                    qid for qid, q in self.questions.items() if q["question"] in e.text
                )
        # A quoted question can contain numbers about time/money and nicknames.
        # Those are game content, not assertions about the voting result.
        masked = text
        for q in self.questions.values():
            masked = masked.replace(normalize(q["question"]), "题目内容")
        targets = {
            p.participant_id
            for p in self.people.values()
            if normalize(p.nickname) in masked
        }
        if not targets and pid:
            targets = {pid}
        return masked, explicit, referenced, targets

    def votes(self, qid, targets):
        q = self.questions[qid]
        return [
            x["votes"]
            for x in q["distribution"]
            if not targets or x["participant_id"] in targets
        ]

    def check(self, original, refs, pid=None, public=True):
        text, explicit, referenced, targets = self.context(original, refs, pid)
        total_scope = bool(
            re.search(r"本局|这局|总票数|总共|总计|累计|一共|共获得|共收到", text)
        )
        every_question = bool(re.search(r"每(?:一|道)?题|每道题|所有题|全部题", text))
        questions = set(self.questions) if every_question else explicit or referenced
        # Explicit question names / ordinals always override other references.
        is_question = bool(
            explicit
            or every_question
            or re.search(r"这(?:道|一)?题|这(?:个)?问题|该题|这些题", text)
        )

        def check_question_votes(votes, denominator=None):
            if not questions:
                raise ClaimMismatch("ambiguous_question_votes")
            if denominator is not None and denominator != self.facts.participant_count:
                raise ClaimMismatch("wrong_voter_count")
            for target in targets or {None}:
                checks = [
                    votes in self.votes(qid, {target} if target else set())
                    for qid in questions
                ]
                if not (all(checks) if every_question else any(checks)):
                    raise ClaimMismatch("wrong_question_votes")

        # Ratios are checked against the actual question's target distribution.
        # 4/4 cannot pass just because the room has four players or another
        # question happened to be unanimous.
        for match in re.finditer(rf"({NUMBER})/({NUMBER})(?:个|位|名)?(?:人|票)", text):
            check_question_votes(number(match[1]), number(match[2]))
        for match in re.finditer(
            rf"({NUMBER})分之({NUMBER})(?:的)?(?:人|参与者|玩家)", text
        ):
            check_question_votes(number(match[2]), number(match[1]))

        # Only an assertion verb + count is a received-vote statement.
        for match in re.finditer(
            rf"(?:获得|获|收到|拿到|收获|得到|拿下|各得|各有|各拿|各获得)(?:了|共|总共|总计|一共)?({NUMBER})票",
            text,
        ):
            votes = number(match[1])
            if explicit or (is_question and not total_scope):
                check_question_votes(votes)
            elif targets:
                if any(self.people[t].total_votes_received != votes for t in targets):
                    raise ClaimMismatch("wrong_total_votes")
            else:
                raise ClaimMismatch("ambiguous_vote_target")
        for match in re.finditer(
            rf"(?:总票数|总计票数)(?:为|是|有|达到|:)?({NUMBER})", text
        ):
            if not targets or any(
                self.people[t].total_votes_received != number(match[1]) for t in targets
            ):
                raise ClaimMismatch("wrong_total_votes")

        # Explicit counts of people selecting a target, including private
        # self/other differences. A generic room-size claim is checked below.
        for match in re.finditer(
            rf"(?<![\d/])(?:有)?({NUMBER})(?:个|位|名)?人(?:都|一致|全部|共同)?(?:选择|选中|认为)",
            text,
        ):
            count = number(match[1])
            others = "其他" in text[max(0, match.start() - 8) : match.start()]
            if others:
                if public or not targets or not questions:
                    raise ClaimMismatch("ambiguous_other_votes")
                for target in targets:
                    differences = self.people[target].self_other_differences
                    if not any(
                        d.question_id in questions and d.votes_from_others == count
                        for d in differences
                    ):
                        raise ClaimMismatch("wrong_other_votes")
            else:
                check_question_votes(count)

        for match in re.finditer(
            rf"(?:本局|这局|本轮|房间)(?:共有|有|是|一共|共)?({NUMBER})(?:个|位|名)?(?:人|玩家|参与者|朋友)",
            text,
        ):
            if number(match[1]) != self.facts.participant_count:
                raise ClaimMismatch("wrong_room_size")
        for match in re.finditer(
            rf"({NUMBER})(?:个|位|名)?(?:人|玩家|参与者|朋友)(?:的投票|参加|参与|一起玩)",
            text,
        ):
            if number(match[1]) != self.facts.participant_count:
                raise ClaimMismatch("wrong_room_size")
        for match in re.finditer(rf"其他({NUMBER})(?:个|位|名)?人", text):
            if number(match[1]) != self.facts.participant_count - 1:
                raise ClaimMismatch("wrong_other_people_count")
        for match in re.finditer(
            rf"(?:本局|这局|本轮|总共|一共|共有|总计)(?:共有|有|共)?({NUMBER})(?:道|个)?(?:题|问题)",
            text,
        ):
            if number(match[1]) != self.facts.question_count:
                raise ClaimMismatch("wrong_question_count")

        if re.search(
            r"全票|全员一致|一致认为|一致选择|(?:所有人都|大家都).{0,4}(?:选择|投票|觉得)|全体选择",
            text,
        ):
            all_questions = bool(
                re.search(r"每(?:一|道)?题|每道题|所有题|全部题", text)
            )
            scoped = set(self.questions) if all_questions else questions
            if not scoped:
                raise ClaimMismatch("ambiguous_unanimity")
            checks = [
                self.facts.participant_count in self.votes(qid, targets)
                for qid in scoped
            ]
            if not (all(checks) if all_questions else any(checks)):
                raise ClaimMismatch("false_unanimity")

        if re.search(r"唯一.{0,3}(?:第一|赢家|冠军|最高票)|独占第一|独占鳌头", text):
            scoped = explicit or (
                referenced if is_question and not total_scope else set()
            )
            if scoped:
                valid = all(
                    len(self.questions[qid]["winner_ids"]) == 1
                    and (
                        not targets or targets == set(self.questions[qid]["winner_ids"])
                    )
                    for qid in scoped
                )
            else:
                maximum = max(p.total_votes_received for p in self.people.values())
                winners = {
                    p.participant_id
                    for p in self.people.values()
                    if p.total_votes_received == maximum
                }
                valid = len(winners) == 1 and (not targets or targets == winners)
            if not valid:
                raise ClaimMismatch("false_unique_winner")

        if (
            public
            and pid
            and self.people[pid].votes_from_others == 0
            and re.search(
                r"群众基础|群众票|(?:大家|其他人|朋友|室友|全宿舍).{0,10}(?:认可|眼中|顺手|选中|给你投|给他投|给她投)|被(?:大家|朋友|室友)",
                text,
            )
        ):
            raise ClaimMismatch("unsupported_other_endorsement")

    def clean(
        self, text, refs, pid, public, fallback, path, corrections, prose_check=None
    ):
        kept = []
        for sentence in re.split(r"(?<=[。！？!?；;])|\n+", text):
            if not sentence.strip():
                continue
            try:
                if prose_check:
                    prose_check(sentence, public)
                self.check(sentence, refs, pid, public)
            except ClaimMismatch as e:
                corrections.append({"field": path, "reason": str(e)})
            else:
                kept.append(sentence)
        return "".join(kept).strip() or fallback
