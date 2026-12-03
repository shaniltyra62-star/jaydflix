import { handleConfigRequest } from './_lib/cinevaApi';

export default async function handler(req: any, res: any) {
  await handleConfigRequest(req, res);
}
