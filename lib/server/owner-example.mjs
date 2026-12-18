import examples from '../../content/hq98/owner-examples.json' with {type:'json'};
import mechanisms from '../../content/hq98/owner-mechanisms.json' with {type:'json'};
import {comparable,topicText} from './validation.mjs';

const transferRules=[
 ['HQ98-OWNER-01',/丁寧に包|きれいに磨|美しい.*(?:物|もの)/u],
 ['HQ98-OWNER-02',/(?:カメラ|認証|センサー|検知).*(?:表示|機能|通知)/u],
 ['HQ98-OWNER-03',/(?:春|夏|秋|冬|季節).*(?:瞬間|とき|時)/u],
];

export function selectOwnerExample(topic,{used=[],avoid=[]}={}){
 const key=comparable(topicText(topic));
 const exact=examples.find(row=>comparable(row.topic)===key);
 const id=exact?.id??transferRules.find(([,pattern])=>pattern.test(key))?.[0];
 const row=examples.find(row=>row.id===id);
 if(!row||used.includes(id)||avoid.some(answer=>comparable(answer)===comparable(row.answer)))return null;
 return {...row,mechanism:mechanisms[id],mechanismOnly:!exact,checkReferenceSimilarity:true};
}
