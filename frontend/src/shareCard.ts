import { MODE_LABELS, resultSummary, participantSubtitle } from "./modeLabels";
import type { Result } from "./api";
import { translate } from "./i18n";

export async function saveShareCard(result: Result) {
  const t = (value: string) => translate(result.language || "zh-CN", value);
  await document.fonts.ready;
  const theme = getComputedStyle(document.documentElement);
  const ink = theme.getPropertyValue("--ink").trim();
  const muted = theme.getPropertyValue("--muted").trim();
  const background = theme.getPropertyValue("--page-bg").trim();
  const surface = theme.getPropertyValue("--surface").trim();
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 620 + result.participants.length * 220;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(t("浏览器暂不支持保存分享卡"));
  const font =
    '"Noto Sans CJK SC", "Microsoft YaHei", "Yu Gothic", "Malgun Gothic", sans-serif';
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const text = (
    value: string,
    x: number,
    y: number,
    width: number,
    size: number,
    color = ink,
    bold = false,
    maxLines = 3,
  ) => {
    ctx.font = `${bold ? "700" : "400"} ${size}px ${font}`;
    ctx.fillStyle = color;
    let line = "",
      row = 0;
    for (const char of value) {
      if (ctx.measureText(line + char).width > width && line) {
        ctx.fillText(line, x, y + row * size * 1.55);
        row++;
        line = "";
        if (row >= maxLines) return;
      }
      line += char;
    }
    if (line) ctx.fillText(line, x, y + row * size * 1.55);
  };
  text(
    `Piksy · ${t(MODE_LABELS[result.game_mode])} · ${t("朋友的这一局")}`,
    70,
    100,
    940,
    27,
    muted,
    true,
  );
  text(result.title, 70, 190, 940, 48, ink, true, 3);
  text(resultSummary(result), 70, 410, 940, 29, muted, false, 3);
  result.participants.forEach((p, i) => {
    const y = 530 + i * 220;
    ctx.fillStyle = surface;
    ctx.beginPath();
    ctx.roundRect(60, y, 960, 190, 25);
    ctx.fill();
    const role = result.analysis.data?.participant_results.find(
      (r) => r.participant_id === p.participant_id,
    );
    text(p.nickname, 90, y + 55, 850, 30, muted, true, 1);
    text(
      role?.role_name || t("这一局的朋友印象"),
      90,
      y + 113,
      830,
      42,
      ink,
      true,
      1,
    );
    text(
      role?.role_tagline || participantSubtitle(result, p.participant_id),
      90,
      y + 158,
      850,
      23,
      muted,
      false,
      1,
    );
  });
  text(
    t("娱乐解说 · 角色来自本局选择，朋友的故事远不止这一面"),
    70,
    canvas.height - 35,
    940,
    21,
    muted,
    false,
    1,
  );
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(t("分享卡保存失败")))),
      "image/png",
    ),
  );
  const url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download = `${t(MODE_LABELS[result.game_mode])}-${t("这一局的角色")}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
