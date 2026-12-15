import {NextResponse} from "next/server";
import {neonAuth} from "@/lib/auth/server";
import {env,flags} from "@/lib/env";
import {allowedGoogleAuthRoute} from "@/lib/auth/google-policy";
type Handler=ReturnType<ReturnType<typeof neonAuth>["handler"]>;
const unavailable=()=>NextResponse.json({error:"not found"},{status:404});
export async function GET(...args:Parameters<Handler["GET"]>){
 if(env().BENJI_GOOGLE_SIGNIN_ENABLED!=="true"||!flags.hasNeonAuth()||!allowedGoogleAuthRoute("GET",new URL(args[0].url).pathname))return unavailable();
 return neonAuth().handler().GET(...args);
}
export async function POST(...args:Parameters<Handler["POST"]>){
 if(env().BENJI_GOOGLE_SIGNIN_ENABLED!=="true"||!flags.hasNeonAuth()||!allowedGoogleAuthRoute("POST",new URL(args[0].url).pathname))return unavailable();
 try{
  const body=await args[0].clone().json();
  const origin=new URL(env().APP_URL??"").origin;
  if(body.provider!=="google"||body.callbackURL!==origin+"/login"||body.idToken||body.requestSignUp===true||body.errorCallbackURL||body.newUserCallbackURL)return unavailable();
 }catch{return unavailable();}
 return neonAuth().handler().POST(...args);
}
