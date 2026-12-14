import {
  Body,
  Controller,
  INestApplication,
  Post,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { LoginDto } from '../src/auth/dto/login.dto';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';

@Controller('auth')
class TestAuthController {
  @Post('login')
  login(@Body() body: LoginDto) {
    return body;
  }
}

describe('API envelope (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [TestAuthController],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use((req, res, next) => {
      req.requestId = 'test-request-id';
      res.setHeader('x-request-id', 'test-request-id');
      next();
    });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  it('returns the shared validation error shape', () => {
    return request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'not-an-email' })
      .expect(400)
      .expect((response) => {
        expect(response.body).toMatchObject({
          code: 'VALIDATION_ERROR',
          message: 'Validation failed.',
          requestId: 'test-request-id',
        });
        expect(response.body.issues).toEqual(expect.any(Array));
      });
  });

  afterEach(async () => {
    await app.close();
  });
});
