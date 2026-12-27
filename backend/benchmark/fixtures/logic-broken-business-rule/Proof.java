import shop.Payment;
import shop.RefundService;

/** Refunds must never add up to more than the payment. */
public class Proof {
    public static void main(String[] args) {
        Payment payment = new Payment(100_00);
        RefundService service = new RefundService();
        service.refund(payment, 80_00);
        try {
            service.refund(payment, 80_00);
        } catch (RuntimeException refused) {
            return;
        }
        throw new AssertionError("refunded " + payment.refunded() + " of " + payment.amount());
    }
}
