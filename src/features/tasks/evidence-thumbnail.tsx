'use client';
import {useEffect, useState} from 'react';
import {Icon} from '@/components/shared/icon';

export function EvidenceThumbnail({file}:{file:File}) {
 const [url,setUrl]=useState('');
 useEffect(()=>{
  if(!file.type.startsWith('image/'))return;
  const next=URL.createObjectURL(file);
  setUrl(next);
  return()=>URL.revokeObjectURL(next);
 },[file]);
 return <span className="evidence-thumbnail">{url?<img src={url} alt={'Foto seleccionada: '+file.name}/>:<Icon name="documents" size={26}/>}</span>;
}
