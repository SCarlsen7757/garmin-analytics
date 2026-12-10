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
