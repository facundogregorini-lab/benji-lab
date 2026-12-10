"use client";
import {useRef,useState,useEffect,useId} from "react";
import {Mic,MicOff} from "lucide-react";
type SpeechResult={isFinal:boolean;0:{transcript:string}};
type Recognition={lang:string;continuous:boolean;interimResults:boolean;onresult:((e:{resultIndex:number;results:ArrayLike<SpeechResult>})=>void)|null;onerror:(()=>void)|null;onend:(()=>void)|null;start:()=>void;stop:()=>void};
type SpeechWindow=Window&{SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
export function MandateField({initial="",required=false}:{initial?:string;required?:boolean}){
 const fieldId=useId();
 const [value,setValue]=useState(initial),[recording,setRecording]=useState(false),[message,setMessage]=useState("");
 const ref=useRef<Recognition|null>(null);
 useEffect(()=>()=>{try{ref.current?.stop()}catch{}},[]);
 function toggle(){
 if(recording){ref.current?.stop();return;}
 const w=window as SpeechWindow;const Constructor=w.SpeechRecognition??w.webkitSpeechRecognition;
 if(!Constructor){setMessage("Este navegador no admite dictado. Podés escribir o usar el dictado del teclado.");return;}
 const r=new Constructor();ref.current=r;r.lang="es-AR";r.continuous=true;r.interimResults=false;
 r.onresult=e=>{const chunks:string[]=[];for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)chunks.push(e.results[i][0].transcript);if(chunks.length)setValue(v=>(v+(v?" ":"")+chunks.join(" ")).slice(0,6000));};
 r.onend=()=>setRecording(false);r.onerror=()=>{setMessage("No se pudo usar el micrófono. Revisá los permisos o escribí el texto.");setRecording(false);};
 try{r.start();setRecording(true);setMessage("");}catch{setMessage("No se pudo iniciar el dictado.");}
 }
 return <div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><label htmlFor={fieldId} className="font-medium">Mitigaciones personalizadas</label><button type="button" onClick={toggle} aria-pressed={recording} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-strong px-3 text-sm text-accent">{recording?<MicOff size={16}/>:<Mic size={16}/>} {recording?"Detener dictado":"Dictar por voz"}</button></div><textarea id={fieldId} name="mandate" required={required} minLength={required?10:undefined} maxLength={6000} rows={7} value={value} onChange={e=>setValue(e.target.value)} className="w-full rounded-xl border border-border bg-bg p-4 text-base leading-relaxed" placeholder="Ej.: priorizá compañías rentables y con poca deuda; evitá sectores que no entiendo; buscá oportunidades de largo plazo y mantené efectivo si no hay buenas alternativas."/><div className="flex justify-between gap-2 text-xs text-muted"><span>Describí objetivos, preferencias y riesgos que querés evitar.</span><span>{value.length}/6000</span></div><p className="text-xs text-muted">El dictado puede enviar audio al servicio de reconocimiento de tu navegador. Benji no guarda audio ni llama a su API de IA para transcribir. Revisá el texto antes de guardar.</p>{message&&<p role="status" className="text-xs text-warn">{message}</p>}</div>;
}
