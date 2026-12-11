import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
test('Google BD: correos verificados, membresía activa e invitación vinculada sin conceder roles',{timeout:120000},async()=>{
 const db=new PGlite({extensions:{pgcrypto}});try{
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create schema auth; create schema storage;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,owner_id text,metadata jsonb);
 alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated;grant select,insert,delete on storage.objects to authenticated;
 create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;`);
 await db.exec('alter table auth.users add column email_confirmed_at timestamptz default now(), add column banned_until timestamptz');
 for(const file of readdirSync('supabase/migrations').filter(file=>file.endsWith('.sql')).sort())await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));

 const owner='11111111-1111-4111-8111-111111111111',invited='22222222-2222-4222-8222-222222222222',outsider='33333333-3333-4333-8333-333333333333';
 await db.query("insert into auth.users(id,email) values($1,'owner@test.invalid'),($2,'invited@test.invalid'),($3,'outsider@test.invalid')",[owner,invited,outsider]);
 await db.query("select private.bootstrap_organization('Google','google',$1)",[owner]);
 const org=(await db.query<{id:string}>("select id from organizations where slug='google'")).rows[0].id;
 const project=(await db.query<{id:string}>("insert into projects(organization_id,code,name) values($1,'G1','Google') returning id",[org])).rows[0].id;
 const role=(await db.query<{id:string}>("select id from roles where organization_id=$1 and code='member'",[org])).rows[0].id;
 const invitation=(await db.query<{id:string}>("insert into email_invitations(organization_id,project_id,role_id,email,invited_by,auth_user_id,status) values($1,$2,$3,'invited@test.invalid',$4,$5,'sent') returning id",[org,project,role,owner,invited])).rows[0].id;
 const actor=async(id:string)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 const check=async()=>(await db.query<{v:any}>('select nexo_google_login_access() v')).rows[0].v;
 await actor(owner);assert.deepEqual(await check(),{allowed:true,next:'/'});
 await actor(outsider);assert.deepEqual(await check(),{allowed:false});
 await actor(invited);assert.deepEqual(await check(),{allowed:true,next:'/aceptar-invitacion?id='+invitation+'&version=1'});
 await db.exec('reset role');
 assert.equal((await db.query('select * from project_members where project_id=$1',[project])).rows.length,0);
 assert.equal((await db.query<{status:string}>("select status from email_invitations where id=$1",[invitation])).rows[0].status,'sent');
 await db.query('update auth.users set email_confirmed_at=null where id=$1',[invited]);await actor(invited);assert.deepEqual(await check(),{allowed:false});
 await db.exec('reset role');await db.query('update auth.users set email_confirmed_at=now() where id=$1',[invited]);await db.query("update email_invitations set status='revoked' where id=$1",[invitation]);await actor(invited);assert.deepEqual(await check(),{allowed:false});
 await db.exec('reset role');await db.query("update email_invitations set status='sent',expires_at=now()-interval '1 second' where id=$1",[invitation]);await actor(invited);assert.deepEqual(await check(),{allowed:false});
 await db.exec('reset role');await db.query("update email_invitations set expires_at=now()+interval '1 hour',auth_user_id=$1 where id=$2",[outsider,invitation]);await actor(outsider);assert.deepEqual(await check(),{allowed:false});
 await db.exec('reset role');await db.query("update organization_members set status='suspended' where user_id=$1",[owner]);await actor(owner);assert.deepEqual(await check(),{allowed:false});
 await db.exec('reset role');await db.query("update organization_members set status='active' where user_id=$1",[owner]);await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1",[owner]);await actor(owner);assert.deepEqual(await check(),{allowed:false});
 }finally{await db.close();}
});
