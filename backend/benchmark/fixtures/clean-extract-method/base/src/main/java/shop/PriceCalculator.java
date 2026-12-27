package shop;

public final class PriceCalculator {

    /** Prices are in cents. Ten items or more cost 5 % less. */
    public long total(long price, int quantity) {
        long sum = Math.multiplyExact(price, (long) quantity);
        if (quantity >= 10) {
            return sum - sum * 5 / 100;
        }
        return sum;
    }
}
