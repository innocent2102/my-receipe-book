import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Api, asUser, db, setupApi, USER_A, USER_B } from './helpers.js';

let api: Api;

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(() => {
  db().exec('DELETE FROM user_settings;');
});

describe('/api/user-settings', () => {
  it('starts with calorie tracking on and a 2000 kcal limit', async () => {
    const res = await api.get('/api/user-settings').set(asUser(USER_A));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { calorieTracking: true, dailyCalorieLimit: 2000 } });
  });

  it('keeps tracking on by default when only the limit is saved', async () => {
    const saved = await api.put('/api/user-settings').set(asUser(USER_A)).send({ dailyCalorieLimit: 1500 });
    expect(saved.body.data).toEqual({ calorieTracking: true, dailyCalorieLimit: 1500 });
  });

  it('saves the settings per user and keeps omitted fields', async () => {
    const saved = await api
      .put('/api/user-settings')
      .set(asUser(USER_A))
      .send({ calorieTracking: true, dailyCalorieLimit: 1800 });
    expect(saved.body.data).toEqual({ calorieTracking: true, dailyCalorieLimit: 1800 });

    const disabled = await api.put('/api/user-settings').set(asUser(USER_A)).send({ calorieTracking: false });
    expect(disabled.body.data).toEqual({ calorieTracking: false, dailyCalorieLimit: 1800 });

    expect((await api.get('/api/user-settings').set(asUser(USER_A))).body.data).toEqual({
      calorieTracking: false,
      dailyCalorieLimit: 1800,
    });
    expect((await api.get('/api/user-settings').set(asUser(USER_B))).body.data).toEqual({
      calorieTracking: true,
      dailyCalorieLimit: 2000,
    });
  });

  it.each([
    [{ calorieTracking: 'yes' }],
    [{ dailyCalorieLimit: 100 }],
    [{ dailyCalorieLimit: 20_000 }],
    [{ dailyCalorieLimit: 1800.5 }],
    [{ dailyCalorieLimit: '1800' }],
  ])('rejects %j', async (body) => {
    const res = await api.put('/api/user-settings').set(asUser(USER_A)).send(body);

    expect(res.status).toBe(400);
    expect((await api.get('/api/user-settings').set(asUser(USER_A))).body.data.dailyCalorieLimit).toBe(2000);
  });

  it('requires a user', async () => {
    expect((await api.get('/api/user-settings')).status).toBe(401);
  });
});
