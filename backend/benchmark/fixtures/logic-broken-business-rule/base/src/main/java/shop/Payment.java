package shop;

/** Amounts are in cents. */
public final class Payment {
    private final long amount;
    private long refunded;

    public Payment(long amount) {
        this.amount = amount;
    }

    public long amount() {
        return amount;
    }

    public long refunded() {
        return refunded;
    }

    void addRefund(long cents) {
        refunded += cents;
    }
}
