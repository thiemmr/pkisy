import asyncio
import copy
import json

from pydantic import ValidationError

from ..game_modes import registry
from ..locales import output_instruction


class AnalysisValidationError(Exception):
    def __init__(self, response, reason):
        self.response, self.reason = response, reason


class ResultAnalyst:
    def __init__(self, provider, timeout=60):
        self.provider, self.timeout = provider, timeout

    async def analyze(self, facts):
        # One call for the whole room, with valid identifiers in the native schema.
        async with asyncio.timeout(self.timeout):
            handler = registry.get(facts.game["game_mode"])
            facts = handler.analysis_facts(facts)
            analysis_model = handler.analysis_schema
            schema = analysis_model.model_json_schema()
            person_definition = schema["properties"]["participant_results"]["items"][
                "$ref"
            ].rsplit("/", 1)[-1]
            schema["$defs"][person_definition]["properties"]["participant_id"][
                "enum"
            ] = [p.participant_id for p in facts.participants]
            for definition in schema["$defs"].values():
                for key, prop in definition.get("properties", {}).items():
                    if key in {"highlights", "evidence_ids", "fun_fact_evidence_ids"}:
                        prop["items"]["enum"] = [e.id for e in facts.evidence]
            public_ids = [e.id for e in facts.evidence if not e.private]
            schema["$defs"]["GroupSummary"]["properties"]["evidence_ids"]["items"][
                "enum"
            ] = public_ids
            # Bind each player's ID and references in the provider's schema.
            # A global enum permits the model to mix another player's evidence
            # into a valid player card, which the application must reject.
            variants = []
            for person in facts.participants:
                variant = copy.deepcopy(schema["$defs"][person_definition])
                props = variant["properties"]
                props["participant_id"]["enum"] = [person.participant_id]
                props["highlights"]["items"]["enum"] = [
                    e.id
                    for e in facts.evidence
                    if e.participant_id == person.participant_id and not e.private
                ]
                props["fun_fact_evidence_ids"]["items"]["enum"] = [
                    e.id
                    for e in facts.evidence
                    if e.participant_id == person.participant_id
                ]
                variants.append(variant)
            schema["properties"]["participant_results"]["items"] = {"anyOf": variants}
            schema["properties"]["participant_results"]["minItems"] = len(variants)
            schema["properties"]["participant_results"]["maxItems"] = len(variants)
            finding_definition = schema["properties"]["interesting_findings"]["items"][
                "$ref"
            ].rsplit("/", 1)[-1]
            finding_template = schema["$defs"][finding_definition]
            finding_variants = []
            finding_refs = {}
            for kind in finding_template["properties"]["type"]["enum"]:
                allowed = [
                    e.id
                    for e in facts.evidence
                    if (kind == "self_perception" or not e.private)
                    and (
                        kind not in {"consensus", "disagreement", "self_perception"}
                        or e.kind == kind
                    )
                ]
                if not allowed:
                    continue
                variant = copy.deepcopy(finding_template)
                variant["properties"]["type"]["enum"] = [kind]
                variant["properties"]["evidence_ids"]["items"]["enum"] = allowed
                finding_variants.append(variant)
                finding_refs[kind] = allowed
            schema["properties"]["interesting_findings"]["items"] = {
                "anyOf": finding_variants
            }
            schema["properties"]["share_evidence_ids"]["items"]["enum"] = [
                e.id for e in facts.evidence if not e.private
            ]
            # Some compatible providers do not fully enforce nested anyOf schemas.
            # Make the same boundaries explicit in the instructions; validation
            # below remains authoritative even if the provider ignores them.
            reference_rules = {
                "group_summary.evidence_ids / share_evidence_ids": public_ids,
                "participant_results": [
                    {
                        "participant_id": person.participant_id,
                        "nickname": person.nickname,
                        "highlights": variant["properties"]["highlights"]["items"][
                            "enum"
                        ],
                        "fun_fact_evidence_ids": variant["properties"][
                            "fun_fact_evidence_ids"
                        ]["items"]["enum"],
                    }
                    for person, variant in zip(facts.participants, variants)
                ],
                "interesting_findings.type -> evidence_ids": finding_refs,
            }
            response = await self.provider.generate(
                handler.analyst_prompt
                + output_instruction(facts.game.get("language", "zh-CN"))
                + "\n严格控制长度：group_summary.description、每人summary、每条发现description均不超过160个字符；role_name不超过16字符，role_tagline不超过70字符，share_text不超过130字符。用简短句子，不枚举每道题。"
                + "\n输出前按以下引用白名单逐字段检查。编号必须原样使用，不能跨玩家挪用，不得重复。每人恰好一张卡；highlights至少一项且只能选本人白名单。没有合适趣事时fun_fact=null、fun_fact_evidence_ids=[]。"
                + "interesting_findings的type必须原样选用下列键，不得创造新类型；对应evidence_ids只能选该键的白名单。匿名投票不得暴露任何个人选择，私有事实不得进入解说。\n"
                + json.dumps(reference_rules, ensure_ascii=False),
                {"result_facts": handler.analysis_payload(facts)},
                schema,
            )
            try:
                result = analysis_model.model_validate(response.data).validate_facts(
                    facts
                )
            except ValidationError as e:
                reason = "; ".join(
                    ".".join(map(str, x["loc"])) + ":" + x["msg"]
                    for x in e.errors(include_input=False)
                )[:400]
                raise AnalysisValidationError(response, reason) from None
            except ValueError as e:
                raise AnalysisValidationError(response, str(e)) from None
            return result, response
