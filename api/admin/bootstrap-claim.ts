import { handleBootstrapAdminClaimRequest } from '../_lib/cinevaApi';

export default async function handler(req: any, res: any) {
  await handleBootstrapAdminClaimRequest(req, res);
}
