"use client";
import {useState} from "react";
import {createAuthClient} from "@neon/auth/next";
import {Button} from "@/components/ui";
export function GoogleSignIn(){
 const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 async function signIn(){
  setBusy(true);setError(false);
  try{
   const auth=createAuthClient();
   const result=await auth.signIn.social({provider:"google",callbackURL:window.location.origin+"/login"});
   if(result.error)throw Error("OAuth failed");
  }catch{setError(true);setBusy(false);}
 }
 return <><Button type="button" onClick={signIn} disabled={busy} className="w-full">{busy?"Conectando…":"Continuar con Google"}</Button>{error&&<p role="alert" className="mt-2 text-xs text-neg">Google no está disponible. Podés ingresar con código por correo.</p>}</>;
}
