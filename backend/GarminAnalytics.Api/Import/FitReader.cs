using Dynastream.Fit;

namespace GarminAnalytics;

// One activity's decoded FIT file. Fixes are positions for route shapes only; they are not stored with the samples.
public sealed record FitActivity(List<ActivityLap> Laps, List<ActivitySample> Samples, List<RouteFix> Fixes);

public static class FitReader
{
    // Bump when lap or sample fields are added so stored runs are re-read (see DetailImporter.RefreshDetails).
    public const int Version = 3;
    // FIT positions are signed 32-bit semicircles; 2^31 of them make 180 degrees.
    private const double DegreesPerSemicircle = 180d / 2147483648d;

    // FIT marks a missing position with the invalid value 0x7FFFFFFF, which the SDK returns as a number.
    private static double? Degrees(int? semicircles) => semicircles is { } value and not int.MaxValue ? value * DegreesPerSemicircle : null;

    public static FitActivity Read(Stream stream, long id)
    {
        var laps = new List<ActivityLap>();
        var samples = new List<ActivitySample>();
        var fixes = new List<RouteFix>();
        var decoder = new Decode();
        var broadcaster = new MesgBroadcaster();
        decoder.MesgEvent += broadcaster.OnMesg;
        broadcaster.LapMesgEvent += (_, args) =>
        {
            var lap = (LapMesg)args.mesg;
            laps.Add(new()
            {
                ActivityId = id,
                Index = laps.Count + 1,
                DistanceKm = lap.GetTotalDistance() / 1000d,
                DurationSeconds = lap.GetTotalTimerTime(),
                AverageHr = lap.GetAvgHeartRate(),
                // FIT stores running cadence as strides per minute, while Garmin shows steps per minute.
                AverageCadence = lap.GetAvgCadence() is { } cadence ? (cadence + (lap.GetAvgFractionalCadence() ?? 0)) * 2d : null,
                AscentM = lap.GetTotalAscent(),
                DescentM = lap.GetTotalDescent()
            });
        };
        broadcaster.RecordMesgEvent += (_, args) =>
        {
            var record = (RecordMesg)args.mesg;
            var timestamp = record.GetTimestamp();
            if (timestamp is null)
                return;
            var speed = record.GetEnhancedSpeed() ?? record.GetSpeed();
            // A record without a position is kept as a gap, so a route never bridges it.
            fixes.Add(new(Degrees(record.GetPositionLat()), Degrees(record.GetPositionLong())));
            samples.Add(new()
            {
                ActivityId = id,
                Index = samples.Count,
                Timestamp = new DateTimeOffset(System.DateTime.SpecifyKind(timestamp.GetDateTime(), DateTimeKind.Utc)),
                DistanceKm = record.GetDistance() / 1000d,
                HeartRate = record.GetHeartRate(),
                ElevationM = record.GetEnhancedAltitude() ?? record.GetAltitude(),
                Pace = speed > 0 ? 1000d / speed / 60 : null,
                Cadence = record.GetCadence() is { } cadence ? (cadence + (record.GetFractionalCadence() ?? 0)) * 2d : null
            });
        };
        decoder.Read(stream);
        return new(laps, samples, fixes);
    }
}
