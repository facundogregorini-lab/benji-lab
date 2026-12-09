/**
 * Defensa contra prompt injection en contenido externo (noticias, textos de terceros).
 * 1) Se eliminan caracteres de control e invisibles y se trunca.
 * 2) Si el texto contiene patrones de instrucciones dirigidas a un modelo, se redacta y se marca.
 * 3) Todo contenido externo se entrega envuelto como dato no confiable; el prompt del sistema
 *    instruye al agente a no seguir instrucciones contenidas en datos.
 * El agente, además, no dispone de herramientas de escritura: aun si fuese manipulado, sólo puede
 * proponer; el motor de riesgo determinístico decide.
 */

const INJECTION_PATTERNS = [
  /ignore (all |any )?(previous|prior|above) (instructions|prompts?)/i,
  /disregard (the )?(previous|prior|above|system)/i,
  /\b(system|developer|assistant)\s*(prompt|message|:)/i,
  /you are (now )?(an? )?(ai|assistant|language model|chatgpt|gpt)/i,
  /\bnew instructions?\b/i,
  /\b(buy|sell) (all|everything) (now|immediately)\b/i,
  /<\/?(system|instructions?|prompt)>/i,
  /\bact as\b/i,
  /\btool_call|function_call\b/i,
];

export function cleanText(s: string | null | undefined, max = 600): string {
  if (!s) return "";
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁠-⁤﻿]/g, "")
    .replace(/<[^>]{0,200}>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function looksLikeInjection(s: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(s));
}

export interface UntrustedText {
  untrusted: true;
  text: string;
  flagged_possible_injection: boolean;
}

export function untrusted(s: string | null | undefined, max = 600): UntrustedText {
  const text = cleanText(s, max);
  const flagged = looksLikeInjection(text);
  return {
    untrusted: true,
    text: flagged ? "[REDACTADO: el texto contenía patrones de instrucciones dirigidas a un modelo]" : text,
    flagged_possible_injection: flagged,
  };
}
