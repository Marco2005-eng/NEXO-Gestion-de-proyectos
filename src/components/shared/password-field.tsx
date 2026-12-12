'use client';
import { useId, useState, type InputHTMLAttributes } from 'react';
import { Icon } from './icon';
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string };
export function PasswordField({ label, id, className, ...props }: Props) {
 const generated=useId();const fieldId=id??generated;const [visible,setVisible]=useState(false);
 const toggleLabel=(visible?'Ocultar ':'Mostrar ')+label.toLowerCase();
 return <div className={'password-field '+(className??'')}><label htmlFor={fieldId}>{label}</label><div className="password-input"><input {...props} id={fieldId} type={visible?'text':'password'}/><button type="button" className="password-toggle" aria-label={toggleLabel} title={toggleLabel} aria-controls={fieldId} aria-pressed={visible} onClick={()=>setVisible(value=>!value)}><Icon name={visible?'eye-off':'eye'} size={20}/></button></div></div>;
}
