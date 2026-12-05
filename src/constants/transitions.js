export const ORDER_TRANSITIONS = Object.freeze({
  new: ["under_review", "confirmed", "cancelled", "rejected"],
  under_review: ["confirmed", "cancelled", "rejected"],
  confirmed: ["preparing", "cancelled"],
  preparing: ["ready_for_pickup", "cancelled"],
  ready_for_pickup: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: []
});
