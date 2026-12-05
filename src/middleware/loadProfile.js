import { Customer } from "../models/Customer.js";
import { Supplier } from "../models/Supplier.js";
import { DeliveryBoy } from "../models/DeliveryBoy.js";
import { ApiError } from "../utils/ApiError.js";

export async function loadProfile(req, res, next) {
  let profile;
  if (req.user.role === "customer") {
    profile = await Customer.findOne({ user: req.user.id }).lean();
    if (!profile || profile.status !== "active") throw new ApiError(403, "Profile is inactive");
    req.customer = profile;
  } else if (req.user.role === "supplier") {
    profile = await Supplier.findOne({ user: req.user.id }).lean();
    if (!profile || profile.status !== "active") throw new ApiError(403, "Profile is inactive");
    req.supplier = profile;
  } else if (req.user.role === "delivery") {
    profile = await DeliveryBoy.findOne({ user: req.user.id }).lean();
    if (!profile || profile.status !== "active") throw new ApiError(403, "Profile is inactive");
    req.deliveryBoy = profile;
  }
  next();
}
