export class ApiError extends Error {
 constructor(status,code,message){super(message);this.status=status;this.code=code;}
}
export function fail(status,code,message){throw new ApiError(status,code,message);}
export function uuid(value){
 if(typeof value!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)){
  fail(400,"invalid_id","IDの形式が正しくありません。");
 }
 return value.toLowerCase();
}
export function line(value,limit){
 if(typeof value!=="string" || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value)){
  fail(400,"invalid_text","一行の文字を入力してください。");
 }
 const text=value.trim();
 if(!text || [...text].length>limit) fail(400,"invalid_text",`1〜${limit}文字で入力してください。`);
 return text;
}
export const normalize = value=>value.normalize("NFKC").trim().replace(/\s+/gu," ").toLowerCase();
export const comparable = value=>normalize(value).replace(/[\s\p{P}]/gu,"");
export function topicText(value){
 if(typeof value!=="string" || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value)) return line(value,30);
 return line(value.trim().replace(/(?:ランキング\s*)+$/u,""),30);
}
