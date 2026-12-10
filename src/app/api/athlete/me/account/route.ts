import {NextResponse} from 'next/server';
import {z} from 'zod';
import {apiError,json,readBody} from '@/lib/api-utils';
import {sameOriginRequest,athleteCookieName,athleteSessionMaxAge,createAthleteSession} from '@/lib/coach-auth';
import {changeAthleteCredentials} from '@/lib/athlete-accounts';
import {requireAthleteSession} from '@/lib/athlete-session';
export const runtime='nodejs';
const schema=z.object({currentPassword:z.string().min(1).max(128),username:z.string().trim().min(3).max(32).regex(/^[\p{L}\p{N}._-]+$/u).optional(),newPassword:z.string().min(12).max(128).optional()}).refine(value=>value.username!==undefined||value.newPassword!==undefined,{message:'Informe um novo usuário ou senha.'});
export async function POST(request:Request){if(!sameOriginRequest(request))return json({error:'Origem não autorizada.'},403);try{const session=await requireAthleteSession(request);const input=await readBody(request,schema);const result=await changeAthleteCredentials(session.accountId,session.athleteId,input.currentPassword,{username:input.username??null,password:input.newPassword??null});if(result===null)return json({error:'Conta não encontrada.'},404);if(result===false)return json({error:'Senha atual incorreta.'},401);const response=NextResponse.json({ok:true,username:result.username,passwordChanged:result.passwordChanged},{headers:{'Cache-Control':'no-store'}});if(result.passwordChanged)response.cookies.set(athleteCookieName,createAthleteSession(session.accountId,session.athleteId,result.issuedAt),{httpOnly:true,secure:process.env.VERCEL==='1'||process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:athleteSessionMaxAge});return response;}catch(error){return apiError(error);}}
