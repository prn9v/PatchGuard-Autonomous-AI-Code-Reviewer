package shop;

public final class PriceCalculator {
    private static final int BULK_QUANTITY = 10;
    private static final int BULK_PERCENT = 5;

    /** Prices are in cents. Ten items or more cost 5 % less. */
    public long total(long price, int quantity) {
        long sum = Math.multiplyExact(price, (long) quantity);
        return sum - bulkDiscount(sum, quantity);
    }

    private static long bulkDiscount(long sum, int quantity) {
        return quantity >= BULK_QUANTITY ? sum * BULK_PERCENT / 100 : 0;
    }
}
