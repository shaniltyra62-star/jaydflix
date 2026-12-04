import { handleStatsRequest } from './_lib/cinevaApi';

export default async function handler(req: any, res: any) {
  await handleStatsRequest(req, res);
}
