"""Fixed mode policies. Anonymity protects choices, not room nicknames."""

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class AnswerPrivacy:
    answer_visibility: str
    reveal_answers_after_completion: bool = False
    public_answer_details: bool = False

    def snapshot(self):
        return asdict(self)


POLICIES = {
    "most_likely": AnswerPrivacy("anonymous"),
    "knows_me": AnswerPrivacy("attributed", True),
    "role_test": AnswerPrivacy("private"),
}

# Apply to every nested copy: question rows also occur in consensus/tie sections.
PRIVATE_KEYS = {
    "choices",
    "voter_id",
    "voter_name",
    "voter_participant_id",
    "target_id",
    "target_participant_id",
    "self_votes",
    "votes_from_others",
    "self_other_differences",
    "self_selected",
    "self_perception",
    "answers",
    "selected_option_id",
    "actual_option",
    "guessed_option",
    "comparisons",
}


def without_answer_details(value):
    if isinstance(value, dict):
        return {
            k: without_answer_details(v)
            for k, v in value.items()
            if k not in PRIVATE_KEYS
        }
    if isinstance(value, list):
        return [without_answer_details(v) for v in value]
    return value
