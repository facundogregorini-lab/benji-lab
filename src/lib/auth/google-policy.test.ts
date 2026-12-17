import {describe,it,expect} from "vitest";
import {allowedGoogleAuthRoute,verifiedGoogleEmail,verifiedTokenEmail,googleAuthConfigured,ADMIN_AUTH_ORIGIN,SESSION_MAX_AGE} from "./google-policy";
const email="admin@example.com",allow=[email],p={email,email_verified:true,sub:"google-subject"};
describe("Google-only admin login",()=>{
 it("requires verified Google claims and an allowlisted admin",()=>{
  expect(verifiedGoogleEmail("google",p,allow)).toBe(email);
  expect(verifiedGoogleEmail("google",{...p,email_verified:"true"},allow)).toBeNull();
  expect(verifiedGoogleEmail("google",{...p,email_verified:false},allow)).toBeNull();
  expect(verifiedGoogleEmail("google",{...p,sub:""},allow)).toBeNull();
  expect(verifiedGoogleEmail("google",{...p,email:"other@example.com"},allow)).toBeNull();
  expect(verifiedGoogleEmail("github",p,allow)).toBeNull();
 });
 it("requires the server-issued verified marker and current allowlist",()=>{
  expect(verifiedTokenEmail({email,benjiGoogleVerified:true},allow)).toBe(email);
  expect(verifiedTokenEmail({email},allow)).toBeNull();
  expect(verifiedTokenEmail({email,benjiGoogleVerified:true},[])).toBeNull();
 });
 it("only enables the canonical production host with all secrets",()=>{
  const env={VERCEL_ENV:"production",AUTH_URL:ADMIN_AUTH_ORIGIN,AUTH_GOOGLE_ID:"client",AUTH_GOOGLE_SECRET:"test-secret",AUTH_SECRET:"x".repeat(32)};
  expect(googleAuthConfigured(env)).toBe(true);
  expect(googleAuthConfigured({...env,VERCEL_ENV:"preview"})).toBe(false);
  expect(googleAuthConfigured({...env,AUTH_SECRET:"short"})).toBe(false);
  expect(googleAuthConfigured({...env,AUTH_URL:"https://wrong.example"})).toBe(false);
  expect(SESSION_MAX_AGE).toBe(2592000);
 });
 it("exposes only the Google HTTP sign-in, callback, CSRF, providers and own session",()=>{
  expect(allowedGoogleAuthRoute("GET","/api/auth/callback/google")).toBe(true);
  expect(allowedGoogleAuthRoute("GET","/api/auth/session")).toBe(true);
  expect(allowedGoogleAuthRoute("GET","/api/auth/csrf")).toBe(true);
  expect(allowedGoogleAuthRoute("GET","/api/auth/providers")).toBe(true);
  expect(allowedGoogleAuthRoute("POST","/api/auth/signin/google")).toBe(true);
  expect(allowedGoogleAuthRoute("GET","/api/auth/signin/google")).toBe(false);
  expect(allowedGoogleAuthRoute("POST","/api/auth/callback/google")).toBe(false);
  for(const path of ["/api/auth/sign-up/email","/api/auth/sign-in/social","/api/auth/callback/github","/api/auth/signin/github","/api/auth/signout","/api/auth/admin/create-user"])expect(allowedGoogleAuthRoute("POST",path)||allowedGoogleAuthRoute("GET",path)).toBe(false);
 });
});
