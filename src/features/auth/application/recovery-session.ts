import 'server-only';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
export const recoveryCookie = 'nexo-password-recovery';
export async function recoverySession() {
 const ticket=(await cookies()).get(recoveryCookie)?.value;
 if(!ticket||!/^[0-9a-f-]{36}$/i.test(ticket))return null;
 const client=await createClient();const {data}=await client.auth.getUser();if(!data.user)return null;
 const admin=createAdminClient();
 const record=await admin.from('password_recovery_tickets').select('id').eq('id',ticket).eq('user_id',data.user.id).is('consumed_at',null).gt('expires_at',new Date().toISOString()).maybeSingle();
 return record.data&&!record.error?{client,admin,ticket,user:data.user}:null;
}
