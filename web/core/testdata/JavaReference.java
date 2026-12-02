// Writes java-reference.txt: what the JVM answers for the primitives web/core/jvm.ts and time.ts reproduce, so the
// TypeScript port is checked against Java itself, not against what we believe Java does. Regenerate with any JDK 11+:
//   java web/core/testdata/JavaReference.java > web/core/testdata/java-reference.txt
// Each line: a tag, then space-separated fields. Floats and doubles are given as their bit patterns in hex.
import java.time.*;
import java.time.zone.ZoneOffsetTransition;
import java.util.*;

public class JavaReference {
    public static void main(String[] a) {
        Random r = new Random(20261202L);
        StringBuilder out = new StringBuilder();
        // F: String.format("%.Nf", Float) as the file formats write a Float (joints, aura, aspect, target).
        for (int i = 0; i < 4000; i++) {
            float v = i < 2000 ? (r.nextFloat() * 2 - 1) * (i % 2 == 0 ? 2f : 400f) : Math.round(r.nextFloat() * 20000) / 10000f - 1f;
            int digits = 1 + i % 4;
            out.append("F ").append(Integer.toHexString(Float.floatToRawIntBits(v))).append(' ').append(digits).append(' ')
               .append(String.format(Locale.ROOT, "%." + digits + "f", v)).append('\n');
        }
        // D: String.format("%.Nf", Double) as the pose log writes its angles and ratios.
        for (int i = 0; i < 2000; i++) {
            double v = i % 3 == 0 ? r.nextDouble() * 180 : (i % 3 == 1 ? Math.round(r.nextDouble() * 100000) / 1000.0 : r.nextGaussian());
            int digits = 1 + i % 3;
            out.append("D ").append(Long.toHexString(Double.doubleToRawLongBits(v))).append(' ').append(digits).append(' ')
               .append(String.format(Locale.ROOT, "%." + digits + "f", v)).append('\n');
        }
        // P: Float.parseFloat of the decimals the files hold.
        for (int i = 0; i < 2000; i++) {
            String s = String.format(Locale.ROOT, "%." + (1 + i % 4) + "f", (r.nextDouble() * 2 - 1) * (i % 2 == 0 ? 2 : 400));
            out.append("P ").append(s).append(' ').append(Integer.toHexString(Float.floatToRawIntBits(Float.parseFloat(s)))).append('\n');
        }
        // E and H: kotlin.math.exp(Float) and hypot(Float, Float), i.e. the double function rounded to a float.
        for (int i = 0; i < 2000; i++) {
            float x = -(float) (1 + r.nextInt(400)) / (i % 2 == 0 ? 700f : 2000f);
            out.append("E ").append(Integer.toHexString(Float.floatToRawIntBits(x))).append(' ')
               .append(Integer.toHexString(Float.floatToRawIntBits((float) Math.exp(x)))).append('\n');
            float p = r.nextFloat() * 2 - 1, q = r.nextFloat() * 2 - 1;
            out.append("H ").append(Integer.toHexString(Float.floatToRawIntBits(p))).append(' ')
               .append(Integer.toHexString(Float.floatToRawIntBits(q))).append(' ')
               .append(Integer.toHexString(Float.floatToRawIntBits((float) Math.hypot(p, q)))).append(' ')
               .append(Long.toHexString(Double.doubleToRawLongBits(Math.hypot(p, q)))).append('\n');
        }
        // I: Instant.parse and toString, with every precision Android may have written.
        for (int i = 0; i < 300; i++) {
            long sec = 1_600_000_000L + (long) (r.nextDouble() * 400_000_000L);
            int nano = new int[] {0, r.nextInt(1000) * 1_000_000, r.nextInt(1_000_000) * 1000, r.nextInt(1_000_000_000)}[i % 4];
            Instant t = Instant.ofEpochSecond(sec, nano);
            out.append("I ").append(t).append(' ').append(sec).append(' ').append(nano).append('\n');
        }
        // Z: an instant's local date and time in a zone. A: a local time placed in a zone (DST gaps and overlaps included).
        String[] zones = {"UTC", "Pacific/Auckland", "Europe/London", "America/New_York", "Asia/Kuala_Lumpur", "Australia/Lord_Howe",
            "Asia/Kolkata", "America/St_Johns", "Pacific/Chatham", "Africa/Johannesburg"};
        for (String z : zones) {
            ZoneId zone = ZoneId.of(z);
            for (int i = 0; i < 150; i++) {
                long sec = 1_700_000_000L + (long) (r.nextDouble() * 200_000_000L);
                ZonedDateTime zd = Instant.ofEpochSecond(sec).atZone(zone);
                out.append("Z ").append(z).append(' ').append(sec).append(' ').append(zd.toLocalDate()).append(' ')
                   .append(zd.getHour()).append(' ').append(zd.getMinute()).append(' ').append(zd.getSecond()).append('\n');
            }
            ZonedDateTime from = ZonedDateTime.of(2026, 1, 1, 0, 0, 0, 0, zone);
            ZoneOffsetTransition tr = zone.getRules().nextTransition(from.toInstant());
            for (int k = 0; k < 4 && tr != null; k++) {
                LocalDateTime before = tr.getDateTimeBefore();
                for (int m = -90; m <= 90; m += 15) {
                    LocalDateTime ldt = before.plusMinutes(m);
                    out.append("A ").append(z).append(' ').append(ldt.toLocalDate()).append(' ').append(ldt.getHour()).append(' ')
                       .append(ldt.getMinute()).append(' ').append(ldt.atZone(zone).toEpochSecond()).append('\n');
                }
                tr = zone.getRules().nextTransition(tr.getInstant());
            }
        }
        System.out.print(out);
    }
}
