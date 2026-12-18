import {createHash,timingSafeEqual} from "node:crypto";
import {uuid} from "./validation.mjs";

export function localAdmin(id,password){
 if(!id && !password) return undefined;
 if(!password || password.length<16) throw new Error("Configure a local admin password of at least 16 characters");
 const member={id:uuid(id)};
 const hash=value=>createHash("sha256").update(value).digest();
 const expected=hash("Basic "+Buffer.from("admin:"+password).toString("base64"));
 return req=>timingSafeEqual(hash(req.headers.authorization??""),expected)?member:null;
}
