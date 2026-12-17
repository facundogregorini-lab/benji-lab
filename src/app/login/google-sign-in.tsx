"use client";
import {useState} from "react";
import {signIn} from "next-auth/react";
import {Button} from "@/components/ui";
export function GoogleSignIn(){
 const [pending,setPending]=useState(false);
 const [failed,setFailed]=useState(false);
 async function start(){
  if(pending)return;
  setPending(true);setFailed(false);
  try{
   // Use the actual Auth.js HTTP endpoint instead of a synthetic server-action
   // request so the browser receives the OAuth transaction cookies directly.
   await signIn("google",{redirectTo:"/dashboard"});
  }catch{setFailed(true);}
  finally{setPending(false);}
 }
 return <div><Button type="button" onClick={start} disabled={pending} className="w-full">{pending?"Conectando con Google…":"Continuar con Google"}</Button>{failed&&<p role="alert" className="mt-2 text-xs text-neg">No se pudo iniciar la conexión. Volvé a intentarlo.</p>}</div>;
}
