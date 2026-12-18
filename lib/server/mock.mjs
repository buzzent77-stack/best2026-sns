import {line, comparable} from "./validation.mjs";

const options = [
 [/超能力|能力/u, ["レジで自分の番が来る直前に限り、財布の位置が分かる。","洗濯機の残り一分が本当に一分か分かる。","靴ひもがほどける三歩前だけ分かる。"]],
 [/食べ|料理/u, ["ポテトサラダの上に一枚だけ載ったきゅうり。","おにぎりを包む前に一口分だけ余った海苔。","だし巻きの隣に残った、醤油のしみた大根おろし。"]],
 [/一言|言葉/u, ["「ふたはもう緩めてあります」","「その袋、上が開いてます」","「今のは返信いりません」"]],
 [/瞬間/u, ["袋を一枚取ったら、次の一枚の先だけ出た瞬間。","畳んだ傘の留めひもが一度で届いた瞬間。","食パンの袋だけできれいに結べた瞬間。"]],
 [/持ち|もの|物/u, ["レシートの角を平らにする小さな板。","机の継ぎ目にはまる薄いしおり。","輪ゴムを一本だけ掛ける木のつまみ。"]],
];
const general = ["使う前に、ふたが半分だけ開いていたこと。","誰も気づかないうちに、机のガタつきが止まったこと。","折り目がちょうど一枚分だけ戻ったこと。"];

export async function generateMock({topic,avoid}){
 const pool=options.find(([match])=>match.test(topic))?.[1]??general;
 const answer=pool.find(candidate=>!avoid.some(previous=>comparable(previous)===comparable(candidate)));
 return line(answer,80);
}
