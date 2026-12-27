package shop;

public final class RefundService {

    /** A customer never gets back more than they paid. */
    public void refund(Payment payment, long cents) {
        if (cents <= 0) {
            throw new IllegalArgumentException("The refund must be positive");
        }
        if (payment.refunded() > 0) {
            throw new IllegalStateException("The payment was already refunded");
        }
        if (cents > payment.amount()) {
            throw new IllegalArgumentException("The refund exceeds the payment");
        }
        payment.addRefund(cents);
    }
}
