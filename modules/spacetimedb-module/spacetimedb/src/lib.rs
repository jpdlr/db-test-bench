use spacetimedb::{reducer, table, ReducerContext, Table};

#[table(accessor = benchmark_record, public)]
pub struct BenchmarkRecord {
    #[primary_key]
    pub id: String,
    pub name: String,
    pub email: String,
    pub age: i32,
    pub score: f64,
    pub tags_json: String,
    pub metadata_json: String,
    pub created_at: String,
}

#[reducer(init)]
pub fn init(_ctx: &ReducerContext) {}

#[reducer(client_connected)]
pub fn identity_connected(_ctx: &ReducerContext) {}

#[reducer(client_disconnected)]
pub fn identity_disconnected(_ctx: &ReducerContext) {}

#[reducer]
pub fn insert_record(
    ctx: &ReducerContext,
    id: String,
    name: String,
    email: String,
    age: i32,
    score: f64,
    tags_json: String,
    metadata_json: String,
    created_at: String,
) {
    ctx.db.benchmark_record().insert(BenchmarkRecord {
        id,
        name,
        email,
        age,
        score,
        tags_json,
        metadata_json,
        created_at,
    });
}

#[reducer]
pub fn bulk_insert_records(ctx: &ReducerContext, records_json: String) {
    // Parse JSON array of records
    // Each record is a JSON object with the same fields
    let records: Vec<serde_json::Value> =
        serde_json::from_str(&records_json).unwrap_or_default();

    for r in records {
        ctx.db.benchmark_record().insert(BenchmarkRecord {
            id: r["id"].as_str().unwrap_or_default().to_string(),
            name: r["name"].as_str().unwrap_or_default().to_string(),
            email: r["email"].as_str().unwrap_or_default().to_string(),
            age: r["age"].as_i64().unwrap_or_default() as i32,
            score: r["score"].as_f64().unwrap_or_default(),
            tags_json: r["tags"].to_string(),
            metadata_json: r["metadata"].to_string(),
            created_at: r["created_at"].as_str().unwrap_or_default().to_string(),
        });
    }
}

#[reducer]
pub fn update_record(
    ctx: &ReducerContext,
    id: String,
    name: String,
    email: String,
    age: i32,
    score: f64,
    tags_json: String,
    metadata_json: String,
    created_at: String,
) {
    if let Some(existing) = ctx.db.benchmark_record().id().find(&id) {
        ctx.db.benchmark_record().id().update(BenchmarkRecord {
            name,
            email,
            age,
            score,
            tags_json,
            metadata_json,
            created_at,
            ..existing
        });
    }
}

#[reducer]
pub fn delete_record(ctx: &ReducerContext, id: String) {
    ctx.db.benchmark_record().id().delete(&id);
}

#[reducer]
pub fn delete_all_records(ctx: &ReducerContext) {
    let ids: Vec<String> = ctx
        .db
        .benchmark_record()
        .iter()
        .map(|r| r.id.clone())
        .collect();
    for id in ids {
        ctx.db.benchmark_record().id().delete(&id);
    }
}
