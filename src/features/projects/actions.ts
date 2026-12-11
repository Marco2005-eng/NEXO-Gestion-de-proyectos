"use server";
import {revalidatePath} from 'next/cache';
import {requireUser} from '@/features/auth/application/session';
import type {ProjectLifecycleContext} from './lifecycle';
export async function loadProjectLifecycle(projectId:string):Promise<{ok:true;context:ProjectLifecycleContext}|{ok:false;message:string}>{
 try{const {client}=await requireUser();const {data,error}=await client.rpc('nexo_project_lifecycle_context',{p_project_id:projectId});
 if(error)return {ok:false,message:['PGRST202','42883'].includes(error.code)?'El cierre formal aún no está habilitado. Contacta al administrador para activarlo.':error.message};
 return {ok:true,context:data as ProjectLifecycleContext};
 }catch{return {ok:false,message:'No se pudo consultar el cierre. Revisa la conexión.'};}
}
export async function projectLifecycleCommand(command:string,payload:Record<string,unknown>){
 try{const {client}=await requireUser();const {error}=await client.rpc('nexo_project_lifecycle',{p_command:command,p_payload:payload});
 if(error)return {ok:false,message:error.message};revalidatePath('/','layout');
 return {ok:true,message:command==='approve'?'Confirmación registrada. El proyecto se cierra cuando todos los jefes aprueban.':command==='observe'?'Solicitud observada. Ya puedes resolver las correcciones.':command==='reopen'?'Proyecto reabierto. El cierre anterior permanece en el historial.':'Solicitud registrada. Cada jefe debe confirmar su decisión.'};
 }catch{return {ok:false,message:'No se pudo guardar. Revisa la conexión antes de intentar otra vez.'};}
}
