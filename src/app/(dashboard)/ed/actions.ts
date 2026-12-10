"use server";
import {requireBetaOwner} from "@/lib/auth/beta";
import {sql} from "@/lib/db";
import {revalidatePath} from "next/cache";
export async function setEdEnabled(fd:FormData){
 await requireBetaOwner();
 const v=fd.get("enabled");
 if(v!=="true"&&v!=="false")throw Error("Invalid state");
 await sql()`update ed_settings set enabled=${v==="true"},updated_at=now() where id`;
 revalidatePath("/ed");
}
