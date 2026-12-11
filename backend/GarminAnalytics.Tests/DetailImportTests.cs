using System.Text.Json;
using GarminAnalytics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace GarminAnalytics.Tests;

// Laps, samples and route outlines from activity FIT files.
public sealed class DetailImportTests(DatabaseFixture database) : IntegrationTest(database)
{
    [Fact]
    public async Task DetailsReadASavedFitFileWithoutDownloadingIt()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var activity = new Activity { Id = 654, Name = "Run", Date = new(2026, 10, 25), StartedAt = DateTimeOffset.UtcNow };
        db.Activities.Add(activity);
        db.Payloads.Add(new() { Key = "fit/654", Json = "{}", File = [1, 2, 3], RetrievedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        var client = new FakeClient();
        await NewImport(db, client).Details.Details(activity, TestContext.Current.CancellationToken);
        Assert.Equal(0, client.Downloads);
        // The saved bytes are not a FIT file, which proves they were the ones read.
        Assert.Equal(DetailStatus.UnsupportedFormat, activity.DetailStatus);
    }
    [Fact]
    public async Task NewPendingFilesAreProcessedAfterHistoryWasComplete()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.SyncStates.Add(new() { LastSuccess = DateTimeOffset.UtcNow });
            CompleteHistory(db);
            db.Activities.Add(new() { Id = 992, Name = "Pending file", Date = new(2026, 10, 25), StartedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var services = Services(new FakeClient());
        using var worker = Worker(services);
        await worker.Tick(TestContext.Current.CancellationToken);
        await using var check = fixture.Db();
        Assert.Equal(DetailStatus.Unavailable, (await check.Activities.SingleAsync(TestContext.Current.CancellationToken)).DetailStatus);
        // The System page notes the activity Garmin had no file for.
        await using var scope = services.CreateAsyncScope();
        Assert.Equal("1 without a readable file", await scope.ServiceProvider.GetRequiredService<ActivityFileSource>().NoteAsync(TestContext.Current.CancellationToken));
    }
    [Fact]
    public async Task OlderDetailsAreReReadFromTheSavedFitFile()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.Activities.Add(new() { Id = 993, Name = "Imported earlier", Date = new(2026, 10, 25), StartedAt = DateTimeOffset.UtcNow, DetailStatus = DetailStatus.Available });
            db.ActivityLaps.Add(new() { ActivityId = 993, Index = 1, DistanceKm = 1, DurationSeconds = 300, AverageHr = 140 });
            db.Payloads.Add(new() { Key = "fit/993", File = FitTests.SyntheticFit(), RetrievedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using (var db = fixture.Db())
        {
            var importer = NewImport(db, new FakeClient()).Details;
            Assert.True(await importer.RefreshDetails(TestContext.Current.CancellationToken));
            Assert.False(await importer.RefreshDetails(TestContext.Current.CancellationToken));
        }
        await using var check = fixture.Db();
        var lap = await check.ActivityLaps.SingleAsync(TestContext.Current.CancellationToken);
        Assert.Equal(171, lap.AverageCadence);
        Assert.Equal(12, lap.AscentM);
        Assert.Equal(169, (await check.ActivitySamples.SingleAsync(TestContext.Current.CancellationToken)).Cadence);
        Assert.Equal(FitReader.Version, (await check.Activities.SingleAsync(TestContext.Current.CancellationToken)).DetailVersion);
    }
    [Fact]
    public async Task RouteOutlinesAreComputedFromSavedFitFilesAndAgainWhenTheTrimChanges()
    {
        await fixture.Clear();
        var ct = TestContext.Current.CancellationToken;
        await using (var db = fixture.Db())
        {
            db.Activities.Add(new() { Id = 801, Name = "Loop", Date = new(2026, 10, 25), StartedAt = DateTimeOffset.UtcNow, DetailStatus = DetailStatus.Available, DetailVersion = FitReader.Version });
            db.Activities.Add(new() { Id = 802, Name = "Treadmill", Date = new(2026, 10, 24), StartedAt = DateTimeOffset.UtcNow, DetailStatus = DetailStatus.Available, DetailVersion = FitReader.Version });
            db.Payloads.Add(new() { Key = "fit/801", File = FitTests.GpsFit(RouteShapesTests.Path((0, 0), (3000, 0), (3000, 1000))), RetrievedAt = DateTimeOffset.UtcNow });
            db.Payloads.Add(new() { Key = "fit/802", File = FitTests.SyntheticFit(), RetrievedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);
        }
        await using (var db = fixture.Db())
        {
            var details = NewImport(db, new FakeClient()).Details;
            Assert.True(await details.RefreshRoutes(ct));
            Assert.False(await details.RefreshRoutes(ct));
        }
        await using (var check = fixture.Db())
        {
            var routes = await check.ActivityRoutes.OrderBy(x => x.ActivityId).ToListAsync(ct);
            Assert.Equal([801L, 802L], routes.Select(x => x.ActivityId));
            Assert.All(routes, r => Assert.Equal((RouteShapes.Version, RouteShapeOptions.DefaultTrimMeters), (r.ShapeVersion, r.TrimMeters)));
            Assert.NotNull(routes[0].Segments);
            // A run without GPS is recorded as having no outline, so it is not tried again.
            Assert.Null(routes[1].Segments);
        }
        await using (var db = fixture.Db())
        {
            var store = new ImportStore(db, TimeProvider.System);
            var details = new DetailImporter(db, new GarminFetcher(db, new FakeClient(), TimeProvider.System, store), store, Options.Create(new RouteShapeOptions { Trim = "400" }), NullLogger<DetailImporter>.Instance);
            Assert.True(await details.RefreshRoutes(ct));
            Assert.False(await details.RefreshRoutes(ct));
        }
        await using var after = fixture.Db();
        Assert.All(await after.ActivityRoutes.ToListAsync(ct), r => Assert.Equal(400, r.TrimMeters));
    }
}
