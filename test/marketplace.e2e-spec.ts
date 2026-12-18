import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import type { Connection } from 'mongoose';
import request from 'supertest';
import { configureApp } from '../src/bootstrap/configure-app';

type Session = { access: string; refresh: string };
type Category = { id: number; name: string; sub_categories: Category[] };
type Order = { id: string; total: number; items: { id: string }[] };
type Page<T> = { results: T[] };

function json<T>(response: { text: string }): T {
  return JSON.parse(response.text) as T;
}

function rows<T>(response: { text: string }): T[] {
  const result = json<T[] | Page<T>>(response);
  return Array.isArray(result) ? result : result.results;
}

function expectCategoryTree(categories: Category[]): void {
  for (const category of categories) {
    expect(Number.isSafeInteger(category.id)).toBe(true);
    expect(category.id).toBeGreaterThan(0);
    expect(category.name).toMatch(/\S/);
    expect(Array.isArray(category.sub_categories)).toBe(true);
    expectCategoryTree(category.sub_categories);
  }
}

describe('marketplace HTTP contracts', () => {
  let app: INestApplication<Server>;
  let databaseName: string;
  let mail: Server;
  let uploads: string;
  const messages = new Map<string, string>();

  beforeAll(async () => {
    const uri = process.env.MONGODB_TEST_URI;
    if (!uri) throw new Error('Provide MONGODB_TEST_URI for the isolated integration database');
    const base = new URL(uri);
    databaseName = 'sviy_test_' + randomUUID().replaceAll('-', '');
    base.pathname = '/' + databaseName;
    process.env.DB_HOST = base.toString();
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    mail = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const message = JSON.parse(Buffer.concat(chunks).toString()) as {
          to: string[];
          html: string;
        };
        messages.set(message.to[0], message.html);
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ id: randomUUID() }));
      });
    });
    mail.listen(0, '127.0.0.1');
    await once(mail, 'listening');
    uploads = await mkdtemp(join(tmpdir(), 'sviy-photos-'));
    process.env.CLOUDINARY_URL = '';
    process.env.CATALOG_UPLOAD_DIR = uploads;
    process.env.RESEND_API_KEY = 'test-fixture';
    process.env.AUTH_EMAIL_FROM = 'test@example.test';
    process.env.AUTH_EMAIL_API_URL = 'http://127.0.0.1:' + (mail.address() as AddressInfo).port;
    const { AppModule } = jest.requireActual<typeof import('../src/app.module')>('../src/app.module');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<INestApplication<Server>>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    if (mail) await new Promise<void>((resolve, reject) => mail.close((err) => (err ? reject(err) : resolve())));
    if (!app) return;
    try {
      const connection = app.get<Connection>(getConnectionToken());
      if (connection.name === databaseName) await connection.dropDatabase();
    } finally {
      await app.close();
      await rm(uploads, { recursive: true, force: true });
    }
  });

  async function account(email: string) {
    const api = request(app.getHttpServer());
    const password = 'ExamplePassword123';
    const signup = await api.post('/api/account/user/register/').send({
      email,
      password,
      full_name: 'Тест Маркетплейсу',
      phone: '+38 (097) 000 0001',
    });
    expect(signup.status).toBeGreaterThanOrEqual(200);
    expect(signup.status).toBeLessThan(300);
    const login = await api.post('/api/account/user/login/').send({ email, password });
    expect(json<Session>(login).access).toEqual(expect.any(String));
    return {
      access: String(json<Session>(login).access),
      refresh: String(json<Session>(login).refresh),
    };
  }

  it('rotates a session and revokes refresh on logout', async () => {
    const api = request(app.getHttpServer());
    const user = await account('session@example.test');
    const updated = await api
      .patch('/api/account/user/update_me/')
      .auth(user.access, { type: 'bearer' })
      .send({ full_name: 'Оновлений Профіль' });
    expect(json<{ full_name: string }>(updated).full_name).toBe('Оновлений Профіль');
    const rotated = await api.post('/api/account/user/refresh/').send({ refresh: user.refresh });
    expect(json<Session>(rotated).refresh).toEqual(expect.any(String));
    expect(json<Session>(rotated).refresh).not.toBe(user.refresh);
    const logout = await api.post('/api/account/user/logout/').send({ refresh: json<Session>(rotated).refresh });
    expect([200, 201, 204]).toContain(logout.status);
    await api
      .post('/api/account/user/refresh/')
      .send({ refresh: json<Session>(rotated).refresh })
      .expect(401);
    await api.get('/api/account/user/retrieve_me/').expect(401);
  });

  it('applies only one concurrent change using the same current password', async () => {
    const email = 'password-change@example.test';
    const user = await account(email);
    const api = request(app.getHttpServer());
    const passwords = ['FirstChange123', 'SecondChange123'];
    const results = await Promise.all(
      passwords.map((newPassword) =>
        api
          .put('/api/account/user/set_password_me/')
          .auth(user.access, { type: 'bearer' })
          .send({ password: 'ExamplePassword123', new_password: newPassword }),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([200, 401]);
    const acceptedPassword = passwords[results.findIndex((r) => r.status === 200)];
    await api.post('/api/account/user/login/').send({ email, password: acceptedPassword }).expect(201);
  });

  it('resets the password with the emailed one-time code and invalidates the old session', async () => {
    const email = 'recovery@example.test';
    const original = await account(email);
    const api = request(app.getHttpServer());
    const sent = await api.post('/api/account/user/reset_password/').send({ email });
    expect([200, 201, 202, 204]).toContain(sent.status);
    const code = messages.get(email)?.match(/\b\d{8}\b/)?.[0];
    expect(code).toBeDefined();
    const confirmation = { email, code, password: 'ChangedPassword123' };
    const reset = await api.post('/api/account/user/reset_password_confirm/').send(confirmation);
    expect([200, 201, 204]).toContain(reset.status);
    const used = await api.post('/api/account/user/reset_password_confirm/').send(confirmation);
    expect(used.status).toBeGreaterThanOrEqual(400);
    await api.post('/api/account/user/refresh/').send({ refresh: original.refresh }).expect(401);
    const login = await api.post('/api/account/user/login/').send({ email, password: confirmation.password });
    expect(json<Session>(login).access).toEqual(expect.any(String));
  });

  it('paginates equally priced listings in stable advert ID order', async () => {
    const api = request(app.getHttpServer());
    const seller = await account('page-order@example.test');
    const ids: number[] = [];
    for (const name of ['Page order A', 'Page order B']) {
      const listing = await api
        .post('/api/catalog/adverts/')
        .auth(seller.access, { type: 'bearer' })
        .send({
          name,
          category: 1001,
          descr: 'Page order fixture',
          price: '10',
          availability: 'available',
          location: 'Львів',
          delivery_methods: ['pickup'],
          payment_methods: ['cash'],
        })
        .expect(201);
      ids.push(json<{ id: number }>(listing).id);
    }

    for (const [index, expectedId] of ids.reverse().entries()) {
      const page = await api
        .get('/api/catalog/adverts/')
        .query({ search: 'Page order', ordering: '-price', page_size: 1, page: index + 1 })
        .expect(200);
      expect(rows<{ id: number }>(page).map((item) => item.id)).toEqual([expectedId]);
    }
  });

  it('accepts review date sorting and rejects order-only fields', async () => {
    const viewer = await account('review-ordering@example.test');
    const list = (ordering: string) =>
      request(app.getHttpServer())
        .get('/api/reviews/mine/')
        .auth(viewer.access, { type: 'bearer' })
        .query({ ordering });
    await list('created_at').expect(200);
    await list('-created_at').expect(200);
    await list('total').expect(400);
    await list('-number').expect(400);
  });

  it('limits advert photos to five, serves the uploaded photos, and fulfils the order once', async () => {
    const api = request(app.getHttpServer());
    const seller = await account('seller@example.test');
    const buyer = await account('buyer@example.test');
    const categories = await api.get('/api/catalog/category/').expect(200);
    const { results: categoryTree } = json<Page<Category>>(categories);
    expect(Array.isArray(categoryTree)).toBe(true);
    expect(categoryTree.length).toBeGreaterThan(0);
    expectCategoryTree(categoryTree);

    let category = categoryTree[0];
    while (category.sub_categories.length) category = category.sub_categories[0];

    const advertFields = {
      category: category.id,
      name: 'Фермерський мед',
      descr: 'Квітковий мед з місцевої пасіки',
      unit: 'kg',
      availability: 'available',
      location: 'Галицький',
    };
    const advert = await api
      .post('/api/catalog/adverts/')
      .auth(seller.access, { type: 'bearer' })
      .send({
        ...advertFields,
        price: '12.50',
        delivery_methods: ['pickup'],
        delivery_comment: '',
        payment_methods: ['cash'],
        payment_card: '',
        payment_comment: '',
      })
      .expect(201);
    const advertId = json<{ id: number }>(advert).id;
    expect(advertId).toEqual(expect.any(Number));
    await api
      .patch(`/api/catalog/adverts/${advertId}/`)
      .auth(buyer.access, { type: 'bearer' })
      .send({ name: 'Updated honey' })
      .expect(404);
    const photo = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWP4v0ARK2IYWhIA+s1wAa0iREYAAAAASUVORK5CYII=',
      'base64',
    );
    const uploadPhotos = (count: number) => {
      const upload = api
        .post('/api/catalog/images/multiple_create/')
        .auth(seller.access, { type: 'bearer' })
        .field('advert', String(advertId));
      for (let index = 0; index < count; index++) {
        upload.attach('files', photo, `honey-${index + 1}.png`);
      }
      return upload;
    };

    await api
      .post('/api/catalog/images/multiple_create/')
      .auth(seller.access, { type: 'bearer' })
      .field('advert', String(advertId))
      .attach('files', Buffer.from('not an image'), 'invalid.png')
      .expect(400);
    await uploadPhotos(6).expect(400);
    const upload = await uploadPhotos(5).expect(201);
    const { data: images } = json<{ data: { id: number; url: string }[] }>(upload);
    expect(images).toHaveLength(5);
    for (const { id, url } of images) {
      expect(Number.isSafeInteger(id)).toBe(true);
      expect(id).toBeGreaterThan(0);
      expect(url).toMatch(/^\/media\//);
    }
    await uploadPhotos(1).expect(400);
    const expectedAdvert = {
      ...advertFields,
      id: advertId,
      price: 12.5,
      images,
    };
    const savedAdvert = await api.get(`/api/catalog/adverts/${advertId}/`).expect(200);
    expect(json<unknown>(savedAdvert)).toMatchObject(expectedAdvert);

    const [image] = images;
    const downloaded = await api.get(image.url).expect(200);
    expect(downloaded.headers['content-type']).toMatch(/image\/png/);

    const catalogue = await api
      .get('/api/catalog/adverts/')
      .query({ search: 'мед', category: category.id })
      .expect(200);
    expect(json<unknown>(catalogue)).toMatchObject({
      count: 1,
      next: null,
      previous: null,
      results: [expectedAdvert],
    });
    const order = {
      items: [{ product_id: json<{ id: number }>(advert).id, quantity: 2 }],
      customer: { name: 'Тест Покупець', location: 'Львів' },
      delivery: { method: 'Самовивіз' },
      payment_method: 'Оплата під час отримання товару',
      comment: '',
    };
    const key = randomUUID();
    const checkout = () =>
      api.post('/api/orders/').auth(buyer.access, { type: 'bearer' }).set('Idempotency-Key', key).send(order);
    const [first, retry] = await Promise.all([checkout(), checkout()]);
    expect([200, 201]).toContain(first.status);
    expect(json<Order>(retry).id).toEqual(json<Order>(first).id);
    expect(Number(json<Order>(first).total)).toBe(25);
    const conflict = await api
      .post('/api/orders/')
      .auth(buyer.access, { type: 'bearer' })
      .set('Idempotency-Key', key)
      .send({ ...order, comment: 'different body' });
    expect(conflict.status).toBe(409);
    const purchases = await api.get('/api/orders/mine/').auth(buyer.access, { type: 'bearer' }).expect(200);
    expect(rows<Order>(purchases)).toHaveLength(1);
    const sales = await api.get('/api/orders/selling/').auth(seller.access, { type: 'bearer' }).expect(200);
    const [sale] = rows<Order>(sales);
    expect(sale.items).toHaveLength(1);
    const sortedSales = await api
      .get('/api/orders/selling/')
      .auth(seller.access, { type: 'bearer' })
      .query({ ordering: '-total' })
      .expect(200);
    expect(rows<Order>(sortedSales)).toEqual([sale]);
    await api
      .patch(`/api/orders/${sale.id}/status/`)
      .auth(buyer.access, { type: 'bearer' })
      .send({ status: 'inprogress' })
      .expect(404);
    for (const status of ['inprogress', 'fulfilled']) {
      const changed = await api
        .patch('/api/orders/' + sale.id + '/status/')
        .auth(seller.access, { type: 'bearer' })
        .send({ status });
      expect(json<{ status: string }>(changed).status).toBe(status);
    }
    const guest = await api.post('/api/orders/').set('Idempotency-Key', randomUUID()).send(order);
    expect([200, 201]).toContain(guest.status);
    const guestPurchase = await api.get('/api/orders/mine/');
    expect(guestPurchase.status).toBe(401);
    const newOrder = await api
      .post('/api/orders/')
      .auth(buyer.access, { type: 'bearer' })
      .set('Idempotency-Key', randomUUID())
      .send(order);
    const cancelPath = '/api/orders/' + json<Order>(newOrder).id + '/cancel/';
    const cancel = await api.post(cancelPath).auth(buyer.access, { type: 'bearer' }).send({});
    expect([200, 201, 204]).toContain(cancel.status);
    const purchase = rows<Order>(purchases)[0];
    const review = await api
      .post('/api/reviews/')
      .auth(buyer.access, { type: 'bearer' })
      .send({
        order_id: purchase.id,
        item_id: purchase.items[0].id,
        rating: 5,
        comment: 'Дякую',
      })
      .expect(201);
    const received = await api
      .get('/api/reviews/mine/?direction=received')
      .auth(seller.access, { type: 'bearer' })
      .expect(200);
    expect(rows<{ id: string }>(received)[0].id).toBe(json<{ id: string }>(review).id);
    const removed = await api
      .delete('/api/reviews/' + json<{ id: string }>(review).id + '/')
      .auth(buyer.access, { type: 'bearer' });
    expect([200, 204]).toContain(removed.status);

    await api.post('/api/account/user/disable_me/').auth(seller.access, { type: 'bearer' }).expect(201);
    await api
      .post('/api/orders/')
      .auth(buyer.access, { type: 'bearer' })
      .set('Idempotency-Key', randomUUID())
      .send(order)
      .expect(400);
    const replay = await checkout();
    expect(json<Order>(replay).id).toBe(json<Order>(first).id);
  });

  it('accepts a marketing inquiry only with valid contact data', async () => {
    const api = request(app.getHttpServer());
    await api
      .post('/api/marketing/inquiries/')
      .send({
        email: 'contact@example.test',
        phone: '+380970000001',
        text: 'Хочу розмістити рекламу',
      })
      .expect(201);
    await api.post('/api/marketing/inquiries/').send({ email: 'incorrect' }).expect(400);
  });
});
