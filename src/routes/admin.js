import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/requireRole.js";
import { validate } from "../middleware/validate.js";
import { imageUpload, prescriptionUpload } from "../middleware/upload.js";
import { ROLES } from "../constants/roles.js";
import * as schemas from "../validators/catalog.js";
import * as controller from "../controllers/catalogController.js";
import * as purchasingSchemas from "../validators/purchasing.js";
import * as purchasingController from "../controllers/purchasingController.js";
import * as orderSchemas from "../validators/orders.js";
import * as orderController from "../controllers/orderController.js";
import * as returnController from "../controllers/returnController.js";
import * as deliverySchemas from "../validators/delivery.js";
import * as deliveryController from "../controllers/deliveryController.js";
import * as financeSchemas from "../validators/finance.js";
import * as financeController from "../controllers/financeController.js";
import * as adminUtilitySchemas from "../validators/adminUtility.js";
import * as adminUtilityController from "../controllers/adminUtilityController.js";

export const adminRouter = Router();

adminRouter.use(authenticate, requireRole(ROLES.SUPER_ADMIN));

adminRouter.get("/categories", validate(schemas.categoryListSchema), controller.listCategories);
adminRouter.post("/categories", validate(schemas.categoryCreateSchema), controller.createCategory);
adminRouter.put("/categories/:id", validate(schemas.categoryUpdateSchema), controller.updateCategory);
adminRouter.delete("/categories/:id", validate(schemas.categoryIdSchema), controller.archiveCategory);
adminRouter.patch("/categories/:id/restore", validate(schemas.categoryIdSchema), controller.restoreCategory);
adminRouter.patch("/categories/:id/status", validate(schemas.categoryStatusSchema), controller.setCategoryStatus);

adminRouter.get("/medicines", validate(schemas.medicineListSchema), controller.listMedicines);
adminRouter.post("/medicines", validate(schemas.medicineCreateSchema), controller.createMedicine);
adminRouter.get("/medicines/:id", validate(schemas.medicineIdSchema), controller.getMedicine);
adminRouter.put("/medicines/:id", validate(schemas.medicineUpdateSchema), controller.updateMedicine);
adminRouter.patch("/medicines/:id/status", validate(schemas.medicineStatusSchema), controller.setMedicineStatus);
adminRouter.delete("/medicines/:id", validate(schemas.medicineIdSchema), controller.archiveMedicine);
adminRouter.patch("/medicines/:id/restore", validate(schemas.medicineIdSchema), controller.restoreMedicine);

adminRouter.get("/inventory/overview", controller.inventoryOverview);
adminRouter.get("/inventory/stock", validate(schemas.inventoryListSchema), controller.inventoryStock);
adminRouter.get("/inventory/batches", validate(schemas.inventoryListSchema), controller.inventoryBatches);
adminRouter.get("/inventory/alerts", controller.inventoryAlerts);
adminRouter.post("/inventory/adjustments", validate(schemas.adjustmentCreateSchema), controller.createAdjustment);
adminRouter.get("/inventory/adjustments", validate(schemas.adjustmentListSchema), controller.listAdjustments);

adminRouter.post("/uploads/image", imageUpload("image"), controller.uploadImage);

adminRouter.get("/suppliers", validate(purchasingSchemas.supplierListSchema), purchasingController.listSuppliers);
adminRouter.post("/suppliers", validate(purchasingSchemas.supplierCreateSchema), purchasingController.createSupplier);
adminRouter.get("/suppliers/:id", validate(purchasingSchemas.supplierIdSchema), purchasingController.getSupplier);
adminRouter.put("/suppliers/:id", validate(purchasingSchemas.supplierUpdateSchema), purchasingController.updateSupplier);
adminRouter.patch("/suppliers/:id/status", validate(purchasingSchemas.supplierStatusSchema), purchasingController.setSupplierStatus);
adminRouter.post("/suppliers/:id/invitation", validate(purchasingSchemas.supplierIdSchema), purchasingController.resendSupplierInvitation);
adminRouter.delete("/suppliers/:id/invitation", validate(purchasingSchemas.supplierIdSchema), purchasingController.cancelSupplierInvitation);
adminRouter.get("/suppliers/:id/ledger", validate(purchasingSchemas.supplierLedgerSchema), purchasingController.supplierLedger);

adminRouter.get("/purchase-orders", validate(purchasingSchemas.poListSchema), purchasingController.listPurchaseOrders);
adminRouter.post("/purchase-orders", validate(purchasingSchemas.poCreateSchema), purchasingController.createPurchaseOrder);
adminRouter.get("/purchase-orders/:id", validate(purchasingSchemas.poIdSchema), purchasingController.getPurchaseOrder);
adminRouter.put("/purchase-orders/:id", validate(purchasingSchemas.poUpdateSchema), purchasingController.updatePurchaseOrder);
adminRouter.post("/purchase-orders/:id/send", validate(purchasingSchemas.poActionSchema), purchasingController.sendPurchaseOrder);
adminRouter.post("/purchase-orders/:id/cancel", validate(purchasingSchemas.poCancelSchema), purchasingController.cancelPurchaseOrder);
adminRouter.post("/purchase-orders/:id/receive", validate(purchasingSchemas.receiveSchema), purchasingController.receivePurchaseOrder);

adminRouter.get("/supplier-payments", validate(purchasingSchemas.paymentListSchema), purchasingController.listSupplierPayments);
adminRouter.post("/supplier-payments", validate(purchasingSchemas.paymentCreateSchema), purchasingController.recordSupplierPayment);

adminRouter.get("/orders", validate(orderSchemas.orderListSchema), orderController.listOrders);
adminRouter.get("/orders/:id", validate(orderSchemas.orderIdSchema), orderController.getOrder);
adminRouter.post("/orders/:id/confirm", validate(orderSchemas.orderIdSchema), orderController.confirmOrder);
adminRouter.post("/orders/:id/reject", validate(orderSchemas.rejectSchema), orderController.rejectOrder);
adminRouter.post("/orders/:id/prescription-review", validate(orderSchemas.prescriptionSchema), orderController.reviewPrescription);
adminRouter.patch("/orders/:id/status", validate(orderSchemas.statusSchema), orderController.updateStatus);
adminRouter.post("/orders/:id/assign", validate(orderSchemas.assignSchema), orderController.assign);
adminRouter.get("/orders/:id/invoice", validate(orderSchemas.orderIdSchema), orderController.invoice);
adminRouter.post("/pos/sales", validate(orderSchemas.posSchema), orderController.posSale);

adminRouter.get("/customers", validate(orderSchemas.customerListSchema), orderController.listCustomers);
adminRouter.get("/customers/:id", validate(orderSchemas.customerIdSchema), orderController.getCustomer);
adminRouter.get("/customers/:id/orders", validate(orderSchemas.customerIdSchema), orderController.customerOrders);
adminRouter.patch("/customers/:id/status", validate(orderSchemas.customerStatusSchema), orderController.setCustomerStatus);

adminRouter.get("/returns", validate(orderSchemas.returnListSchema), returnController.list);
adminRouter.get("/returns/:id", validate(orderSchemas.returnIdSchema), returnController.get);
adminRouter.post("/returns/:id/approve", validate(orderSchemas.returnIdSchema), returnController.approve);
adminRouter.post("/returns/:id/reject", validate(orderSchemas.returnRejectSchema), returnController.reject);
adminRouter.post("/returns/:id/receive", validate(orderSchemas.returnIdSchema), returnController.receive);
adminRouter.post("/returns/:id/inspect", validate(orderSchemas.returnInspectSchema), returnController.inspect);
adminRouter.post("/returns/:id/refund", validate(orderSchemas.returnRefundSchema), returnController.refund);

adminRouter.get("/delivery-boys", validate(deliverySchemas.deliveryBoyListSchema), deliveryController.listDeliveryBoys);
adminRouter.post("/delivery-boys", validate(deliverySchemas.deliveryBoyCreateSchema), deliveryController.createDeliveryBoy);
adminRouter.put("/delivery-boys/:id", validate(deliverySchemas.deliveryBoyUpdateSchema), deliveryController.updateDeliveryBoy);
adminRouter.patch("/delivery-boys/:id/status", validate(deliverySchemas.deliveryBoyStatusSchema), deliveryController.setDeliveryBoyStatus);
adminRouter.post("/delivery-boys/:id/invitation", validate(deliverySchemas.deliveryBoyIdSchema), deliveryController.resendInvitation);
adminRouter.delete("/delivery-boys/:id/invitation", validate(deliverySchemas.deliveryBoyIdSchema), deliveryController.cancelInvitation);

adminRouter.get("/deliveries", validate(deliverySchemas.deliveryListSchema), deliveryController.listDeliveries);
adminRouter.get("/deliveries/unassigned", validate(deliverySchemas.unassignedSchema), deliveryController.unassigned);
adminRouter.get("/deliveries/history", validate(deliverySchemas.deliveryHistorySchema), deliveryController.history);
adminRouter.get("/deliveries/:id", validate(deliverySchemas.deliveryBoyIdSchema), deliveryController.getDelivery);
adminRouter.post("/deliveries/assign", validate(deliverySchemas.assignSchema), deliveryController.assign);
adminRouter.post("/deliveries/:id/reassign", validate(deliverySchemas.reassignSchema), deliveryController.reassign);

adminRouter.get("/expenses", validate(financeSchemas.expenseListSchema), financeController.listExpenses);
adminRouter.post("/expenses", validate(financeSchemas.expenseCreateSchema), financeController.createExpense);
adminRouter.put("/expenses/:id", validate(financeSchemas.expenseUpdateSchema), financeController.updateExpense);
adminRouter.post("/expenses/:id/void", validate(financeSchemas.expenseVoidSchema), financeController.voidExpense);

adminRouter.get("/reports/sales", validate(financeSchemas.reportSchema), financeController.salesReport);
adminRouter.get("/reports/purchases", validate(financeSchemas.reportSchema), financeController.purchaseReport);
adminRouter.get("/reports/profit", validate(financeSchemas.reportSchema), financeController.profitReport);
adminRouter.get("/reports/payments", validate(financeSchemas.reportSchema), financeController.paymentReport);

adminRouter.get("/dashboard/summary", validate(adminUtilitySchemas.dashboardSchema), adminUtilityController.dashboardSummary);
adminRouter.get("/dashboard/sales-chart", validate(adminUtilitySchemas.dashboardSchema), adminUtilityController.salesChart);

adminRouter.get("/notifications", validate(adminUtilitySchemas.notificationListSchema), adminUtilityController.listNotifications);
adminRouter.patch("/notifications/:id/read", validate(adminUtilitySchemas.idSchema), adminUtilityController.markNotificationRead);
adminRouter.post("/notifications/read-all", adminUtilityController.markAllNotificationsRead);
adminRouter.delete("/notifications/:id", validate(adminUtilitySchemas.idSchema), adminUtilityController.deleteNotification);

adminRouter.get("/activity-logs", validate(adminUtilitySchemas.activityListSchema), adminUtilityController.listActivityLogs);
adminRouter.get("/activity-logs/export", validate(adminUtilitySchemas.activityListSchema), adminUtilityController.listActivityLogs);

adminRouter.get("/settings/:section", validate(adminUtilitySchemas.settingsSectionSchema), adminUtilityController.getSettings);
adminRouter.put("/settings/:section", validate(adminUtilitySchemas.settingsUpdateSchema), adminUtilityController.updateSettings);
adminRouter.post("/uploads/receipt", prescriptionUpload("receipt"), adminUtilityController.uploadReceipt);
