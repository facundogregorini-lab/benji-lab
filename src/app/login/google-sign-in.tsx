import {Button} from "@/components/ui";
import {startGoogleSignIn} from "./actions";
export function GoogleSignIn(){
 return <form action={startGoogleSignIn}><Button type="submit" className="w-full">Continuar con Google</Button></form>;
}
