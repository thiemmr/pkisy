"""Render public fact highlights from structured results, without asking AI to count."""

import re

CATEGORIES = {
    "ja": {
        "daily_habits": "日常習慣",
        "emotion": "気持ち",
        "preference": "好み",
        "food": "食べ物",
        "travel": "旅行",
        "decision": "決断",
        "social": "交流",
        "future": "未来",
        "entertainment": "娯楽",
    },
    "ko": {
        "daily_habits": "일상 습관",
        "emotion": "감정",
        "preference": "취향",
        "food": "음식",
        "travel": "여행",
        "decision": "결정",
        "social": "사교",
        "future": "미래",
        "entertainment": "여가",
    },
}


def highlight(facts, evidence, language):
    if language == "zh-CN":
        return evidence["text"]
    mode = facts["game"]["game_mode"]
    person = next(
        (
            p
            for p in facts["participants"]
            if p["participant_id"] == evidence["participant_id"]
        ),
        None,
    )
    if person is None:
        return evidence["text"]
    name = person["nickname"]
    kind = evidence["kind"]
    if mode == "most_likely":
        if not evidence.get("question_id"):
            votes = person["total_votes_received"]
            return {
                "en": f"{name} received {votes} votes in this game.",
                "ja": f"{name}はこのゲームで合計{votes}票を獲得しました。",
                "ko": f"{name}님은 이번 게임에서 총 {votes}표를 받았어요.",
            }[language]
        question = next(
            q
            for q in facts["question_results"]
            if q["question_id"] == evidence["question_id"]
        )
        votes = next(
            c["votes"]
            for c in question["distribution"]
            if c["participant_id"] == evidence["participant_id"]
        )
        total = question["total_voters"]
        content = question["question"]
        return {
            "en": f"{name} received {votes}/{total} votes for “{content}”.",
            "ja": f"「{content}」で{name}は{votes}/{total}票を獲得しました。",
            "ko": f"“{content}”에서 {name}님이 {votes}/{total}표를 받았어요.",
        }[language]
    if mode == "knows_me":
        subject = person["subject_nickname"]
        if kind == "knowledge":
            score = person["knowledge_of_other"]
            correct, total = score["correct"], score["total"]
            return {
                "en": f"{name} guessed {correct}/{total} of {subject}'s answers correctly.",
                "ja": f"{name}は{subject}の答えを{total}問中{correct}問当てました。",
                "ko": f"{name}님은 {subject}님의 답 {total}개 중 {correct}개를 맞혔어요.",
            }[language]
        if kind == "category":
            matched = re.search(r"的([a-z_]+)领域", evidence["text"])
            category = matched.group(1) if matched else ""
            score = person["categories"].get(category)
            if score is None:
                return evidence["text"]
            label = CATEGORIES.get(language, {}).get(
                category, category.replace("_", " ")
            )
            correct, total = score["correct"], score["total"]
            return {
                "en": f"{name} guessed {correct}/{total} about {subject} in {label}.",
                "ja": f"{label}について{name}は{subject}の答えを{total}問中{correct}問当てました。",
                "ko": f"{label} 분야에서 {name}님은 {subject}님의 답 {total}개 중 {correct}개를 맞혔어요.",
            }[language]
    if mode == "role_test" and kind == "profile":
        profile_ids = [
            item["id"]
            for item in facts["evidence"]
            if item["participant_id"] == evidence["participant_id"]
            and item["kind"] == "profile"
        ]
        index = profile_ids.index(evidence["id"])
        dimension_id = list(person["dimensions"])[index]
        dimension = next(
            d["name"] for d in facts["dimension_definitions"] if d["id"] == dimension_id
        )
        score = person["dimensions"][dimension_id]
        raw = person["raw_dimensions"][dimension_id]
        rank = person["relative_ranks"][dimension_id]
        return {
            "en": f"{name}'s {dimension}: {score}/100 (raw {raw}; group rank {rank}, including ties).",
            "ja": f"{name}の{dimension}：{score}/100（元の点数{raw}、グループ内{rank}位、同点含む）。",
            "ko": f"{name}님의 {dimension}: {score}/100 (원점수 {raw}, 그룹 내 {rank}위, 공동 포함).",
        }[language]
    return evidence["text"]
