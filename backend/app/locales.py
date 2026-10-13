"""Product copy saved with a room's language."""

LANGUAGE_NAMES = {"zh-CN": "中文", "en": "English", "ja": "日本語", "ko": "한국어"}

GAMEPLAY = {
    "most_likely": {
        "zh-CN": "每道题从在场朋友中选一个人，也可以选自己。全部答完后，一起揭晓投票结果。",
        "en": "Pick one person for each question, including yourself. Once everyone finishes, reveal the votes together.",
        "ja": "各質問で自分を含む参加者から一人を選びます。全員が答えたら投票結果を一緒に見ましょう。",
        "ko": "질문마다 자신을 포함한 참가자 한 명을 고르세요. 모두 답하면 투표 결과가 공개됩니다.",
    },
    "knows_me": {
        "zh-CN": "先回答自己的真实选择，再猜对方会怎么选。两人都完成后，一起看看谁更了解谁。",
        "en": "Answer for yourself first, then guess your partner's choices. Reveal how well you know each other when both finish.",
        "ja": "まず自分の選択を答え、次に相手の選択を予想します。二人が終わったら、お互いの理解度を見てみましょう。",
        "ko": "먼저 자신의 선택을 답하고 상대방의 선택을 추측하세요. 두 사람 모두 끝나면 서로를 얼마나 아는지 확인하세요.",
    },
    "role_test": {
        "zh-CN": "独立选择最像自己的答案。结束后根据每个人的选择，看看你们组成了怎样的主题团队。",
        "en": "Choose the answers that fit you best. At the end, discover the roles you each play in your themed team.",
        "ja": "自分に一番近い選択肢を選びます。終了後、皆の選択からテーマに沿ったチームの役割が分かります。",
        "ko": "자신과 가장 어울리는 답을 고르세요. 종료 후 각자의 선택을 바탕으로 테마 속 팀 역할을 확인하세요.",
    },
}


def gameplay(mode, language):
    return GAMEPLAY[mode].get(language, GAMEPLAY[mode]["zh-CN"])


def output_instruction(language):
    name = LANGUAGE_NAMES[language]
    return (
        f"\n最终输出语言必须是{name}（{language}）。标题、简介、主题、题目、选项、维度名称、"
        "角色名和所有自然语言文案都用该语言；结构化枚举、字段名、ID、类别值保持 JSON Schema "
        "规定的英文。用户输入的语言可能不同，仍以此处指定的输出语言为准。不要翻译玩家昵称。"
    )
