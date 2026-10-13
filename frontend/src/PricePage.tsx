import {
  ArrowRight,
  CircleHelp,
  Gamepad2,
  Heart,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { Link } from "react-router-dom";
import { PageBack } from "./PageBack";
import { CharacterFace } from "./Avatar";
import { PricingCards } from "./Billing";
import { PriceRays } from "./PricingArt";
import { usePriceText } from "./priceContent";
import "./price.css";

export function PricePage() {
  const pt = usePriceText();
  return (
    <div className="price-page">
      <PageBack />
      <section aria-labelledby="price-title">
        <div className="price-heading">
          <div className="price-doodle price-doodle-left" aria-hidden="true">
            <span>{pt("好游戏，更好的朋友")}</span>
            <Heart size={26} />
          </div>
          <div className="price-cast" aria-hidden="true">
            <PriceRays />
            {[0, 1, 2].map((index) => (
              <CharacterFace key={index} index={index} />
            ))}
            <PriceRays className="price-rays-right" />
          </div>
          <h1 id="price-title">{pt("额度与方案")}</h1>
          <p>{pt("按你喜欢的方式开局，随时和朋友来一局。")}</p>
          <div className="price-doodle price-doodle-right" aria-hidden="true">
            Good Games.
            <br />
            Brighter Together.
            <PriceRays />
          </div>
        </div>
        <PricingCards showcase />
      </section>
      <div className="price-benefits">
        {[
          {
            Icon: UsersRound,
            title: "朋友加入免费",
            body: "邀请朋友一起玩，无需额外付费",
          },
          {
            Icon: Gamepad2,
            title: "随时开始新游戏",
            body: "想玩就玩，把日常变成好时光",
          },
          {
            Icon: ShieldCheck,
            title: "额度规则清晰",
            body: "成功创建新房间才计入次数",
          },
        ].map(({ Icon, title, body }) => (
          <div className="price-benefit" key={title}>
            <Icon size={38} strokeWidth={1.8} aria-hidden="true" />
            <div>
              <h2>{pt(title)}</h2>
              <p>{pt(body)}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="price-help">
        <Link to="/faq">
          <CircleHelp size={21} aria-hidden="true" />
          {pt("有问题？查看额度与方案说明")}
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </div>
      <div className="price-signoff" aria-hidden="true">
        <Heart size={32} />
        <span>
          Play Together.
          <br />
          Always.
        </span>
      </div>
    </div>
  );
}
