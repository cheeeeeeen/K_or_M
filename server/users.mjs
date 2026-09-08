import { createHash } from 'node:crypto';

// This is a user-selected identity, not authentication. Identical names are one user.
export function userIdentity(value) {
  if(typeof value!=='string')throw Error('请先设置用户 ID');
  const userName=value.normalize('NFC').trim();
  if(!/^[\p{L}\p{N}_.@-]{1,40}$/u.test(userName))throw Error('用户 ID 需为 1～40 个字母、汉字、数字或 _ . @ -，不能包含空格');
  const bytes=createHash('sha256').update(JSON.stringify(['km-user-v1',userName]),'utf8').digest().subarray(0,16);
  bytes[6]=(bytes[6]&15)|128;bytes[8]=(bytes[8]&63)|128;
  const h=bytes.toString('hex');
  return {userName,userId:`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`};
}
