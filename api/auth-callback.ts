import { handleAuthCallbackRequest } from './_lib/cinevaApi';

export default async function handler(req: any, res: any) {
  await handleAuthCallbackRequest(req, res);
}
