"use server";
import {requireBetaOwner} from "@/lib/auth/beta";
import {sql} from "@/lib/db";
import {revalidatePath} from "next/cache";
export async function setTrainingEnabled(fd:FormData){
 await requireBetaOwner();
 const v=fd.get("enabled");if(v!=="true"&&v!=="false")throw Error("Invalid state");
 await sql()`update training_settings set enabled=${v==="true"},updated_at=now() where id`;
 revalidatePath("/training");
}
export async function reviewLearning(fd:FormData){
 await requireBetaOwner();
 const id=String(fd.get("id")??""),status=fd.get("status");
 if(!/^[a-f0-9-]{36}$/i.test(id)||(status!=="reviewed"&&status!=="rejected"))throw Error("Invalid review");
 await sql()`update training_learnings set status=${status} where id=${id}::uuid and status='candidate'`;
 revalidatePath("/training");
}