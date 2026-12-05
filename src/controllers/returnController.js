import * as returnService from "../services/returnService.js";

export async function list(req, res) {
  res.json(await returnService.listReturns(req.query));
}
export async function get(req, res) {
  res.json({ data: await returnService.getReturn(req.params.id) });
}
export async function approve(req, res) {
  res.json({ data: await returnService.approveReturn(req.params.id, req.user.id) });
}
export async function reject(req, res) {
  res.json({ data: await returnService.rejectReturn(req.params.id, req.body.reason, req.user.id) });
}
export async function receive(req, res) {
  res.json({ data: await returnService.receiveReturn(req.params.id, req.user.id) });
}
export async function inspect(req, res) {
  res.json({ data: await returnService.inspectReturn(
    req.params.id,
    req.body.disposition,
    req.body.batch,
    req.body.note,
    req.user.id
  ) });
}
export async function refund(req, res) {
  res.json({ data: await returnService.refundReturn(req.params.id, req.body.amount, req.user.id) });
}
