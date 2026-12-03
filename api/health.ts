import { handleHealthRequest } from './_lib/cinevaApi';

export default async function handler(req: any, res: any) {
  await handleHealthRequest(req, res);
}
