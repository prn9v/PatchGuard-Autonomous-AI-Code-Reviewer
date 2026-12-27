import shop.PriceCalculator;

public class Proof {
    public static void main(String[] args) {
        PriceCalculator prices = new PriceCalculator();
        check(prices.total(999, 9), 8991);
        check(prices.total(999, 10), 9491);
        check(prices.total(1, 10), 10);
    }

    private static void check(long actual, long expected) {
        if (actual != expected) throw new AssertionError(actual + " instead of " + expected);
    }
}
