namespace GarminAnalytics;

// Monday-start weeks, as every chart and insight counts them.
public static class Weeks
{
    extension(DateOnly date)
    {
        // Monday is 0 and Sunday 6.
        public int MondayIndex => ((int)date.DayOfWeek + 6) % 7;
        public DateOnly WeekStart => date.AddDays(-date.MondayIndex);
    }
}
