import type { Metadata } from 'next';
import { RequestRecoveryForm } from '@/features/auth/recovery-forms';
export const metadata:Metadata={title:'Recuperar contraseña | Nexo',robots:{index:false,follow:false}};
export default function RecoveryPage(){return <main className="login card"><span className="eyebrow">Nexo</span><h2>Recupera tu acceso</h2><p className="muted">Te enviaremos un enlace personal para crear una nueva contraseña.</p><RequestRecoveryForm/></main>;}
