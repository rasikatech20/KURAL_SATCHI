import { supabase } from './supabase';

export async function completeAuthCallback(callbackUrl: string) {
  const parsedUrl = new URL(callbackUrl);
  const fragmentParams = new URLSearchParams(parsedUrl.hash.slice(1));
  const getParam = (name: string) =>
    fragmentParams.get(name) ?? parsedUrl.searchParams.get(name);

  const callbackError = getParam('error_description') ?? getParam('error');
  if (callbackError) {
    throw new Error(callbackError);
  }

  const code = getParam('code');
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      throw error;
    }
    return;
  }

  const accessToken = getParam('access_token');
  const refreshToken = getParam('refresh_token');
  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) {
      throw error;
    }
    return;
  }

  const tokenHash = getParam('token_hash');
  const type = getParam('type');
  if (tokenHash && (type === 'signup' || type === 'email')) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (error) {
      throw error;
    }
    return;
  }

  throw new Error('This confirmation link is incomplete or has expired.');
}