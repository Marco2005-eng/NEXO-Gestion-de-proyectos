export type ProjectSignoff = {
 id:string;kind:'closure'|'deadline';status:string;summary:string;actual_end_date:string|null;
 proposed_deadline:string|null;based_on_deadline:string|null;requested_at:string;decided_at:string|null;
 reopen_reason:string|null;heads_match:boolean;
 votes:{member_id:string;user_id:string;display_name:string;decision:string;comment:string|null;decided_at:string|null}[];
};
export type ProjectLifecycleContext={
 project:{id:string;status_code:string;planned_end_date:string|null;original_planned_end_date:string|null;actual_end_date:string|null;closed_at:string|null};
 is_head:boolean;heads:{member_id:string;user_id:string;display_name:string}[];blockers:string[];history:ProjectSignoff[];
};
export function limaToday(now=new Date()):string {
 return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function projectTiming(planned:string|null|undefined,actual?:string|null,today=limaToday()) {
 if(!planned)return {label:'Sin fecha prevista',days:0,tone:'neutral'};
 const end=actual||today;
 const days=Math.round((Date.parse(end+'T00:00:00Z')-Date.parse(planned+'T00:00:00Z'))/86400000);
 if(!Number.isFinite(days))return {label:'Sin fecha válida',days:0,tone:'neutral'};
 if(actual)return {label:days>0?'Terminó con '+days+' días de retraso':days<0?'Terminó '+Math.abs(days)+' días antes':'Terminó a tiempo',days,tone:days>0?'late':'on-time'};
 return {label:days>0?'Vencido hace '+days+' días':days===0?'La entrega prevista es hoy':'Faltan '+Math.abs(days)+' días para la entrega',days,tone:days>0?'late':'neutral'};
}
