using Dynastream.Fit;
using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class FitTests
{
    public static byte[] SyntheticFit()
    {
        using var stream = new MemoryStream();
        var encoder = new Encode(ProtocolVersion.V20);
        encoder.Open(stream);
        var file = new FileIdMesg();
        file.SetType(Dynastream.Fit.File.Activity);
        file.SetManufacturer(Manufacturer.Garmin);
        file.SetProduct(1);
        encoder.Write(file);
        var lap = new LapMesg();
        lap.SetTotalDistance(1000);
        lap.SetTotalTimerTime(300);
        lap.SetAvgHeartRate(140);
        lap.SetAvgCadence(85);
        lap.SetAvgFractionalCadence(0.5f);
        lap.SetTotalAscent(12);
        lap.SetTotalDescent(7);
        encoder.Write(lap);
        var record = new RecordMesg();
        record.SetTimestamp(new Dynastream.Fit.DateTime(new System.DateTime(2026, 10, 25, 8, 0, 0, DateTimeKind.Utc)));
        record.SetDistance(500);
        record.SetHeartRate(145);
        record.SetSpeed(10f / 3);
        record.SetAltitude(20);
        record.SetCadence(84);
        record.SetFractionalCadence(0.5f);
        encoder.Write(record);
        encoder.Close();
        return stream.ToArray();
    }
    // An activity file whose records carry the given positions; a null position is written without one.
    public static byte[] GpsFit(IEnumerable<RouteFix> fixes)
    {
        using var stream = new MemoryStream();
        var encoder = new Encode(ProtocolVersion.V20);
        encoder.Open(stream);
        var file = new FileIdMesg();
        file.SetType(Dynastream.Fit.File.Activity);
        file.SetManufacturer(Manufacturer.Garmin);
        file.SetProduct(1);
        encoder.Write(file);
        var time = new System.DateTime(2026, 10, 25, 8, 0, 0, DateTimeKind.Utc);
        foreach (var fix in fixes)
        {
            var record = new RecordMesg();
            record.SetTimestamp(new Dynastream.Fit.DateTime(time));
            if (fix is { Latitude: { } lat, Longitude: { } lon })
            {
                record.SetPositionLat((int)Math.Round(lat / 180 * 2147483648d));
                record.SetPositionLong((int)Math.Round(lon / 180 * 2147483648d));
            }
            encoder.Write(record);
            time = time.AddSeconds(1);
        }
        encoder.Close();
        return stream.ToArray();
    }

    [Fact]
    public void PositionsDecodeFromSignedSemicirclesAndMissingOnesStayGaps()
    {
        using var stream = new MemoryStream(GpsFit([new(-33.5, -70.25), new(null, null), new(10, 20)]));
        var fixes = FitReader.Read(stream, 1).Fixes;
        Assert.Equal(3, fixes.Count);
        Assert.Equal(-33.5, fixes[0].Latitude!.Value, 6);
        Assert.Equal(-70.25, fixes[0].Longitude!.Value, 6);
        Assert.Null(fixes[1].Latitude);
        Assert.Null(fixes[1].Longitude);
        Assert.Equal(20, fixes[2].Longitude!.Value, 6);
    }

    [Fact]
    public void SyntheticFitDecodesLapsAndSamplesWithMetricUnits()
    {
        using var stream = new MemoryStream(SyntheticFit());
        var result = FitReader.Read(stream, 1);
        Assert.Equal(1, result.Laps.Single().DistanceKm);
        Assert.Equal(300, result.Laps.Single().DurationSeconds);
        Assert.Equal(171, result.Laps.Single().AverageCadence); // 85.5 strides/min is 171 steps/min.
        Assert.Equal(12, result.Laps.Single().AscentM);
        Assert.Equal(7, result.Laps.Single().DescentM);
        Assert.Equal(0.5, result.Samples.Single().DistanceKm);
        Assert.Equal(145, result.Samples.Single().HeartRate);
        Assert.Equal(169, result.Samples.Single().Cadence);
        Assert.InRange(result.Samples.Single().Pace!.Value, 4.99, 5.01);
        Assert.Equal(TimeSpan.Zero, result.Samples.Single().Timestamp.Offset);
    }
}
