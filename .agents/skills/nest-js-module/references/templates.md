# NestJS module templates

Read this when you need concrete shapes for module files. The samples use TypeORM + class-validator + Swagger for illustration. **Adapt to the project's actual ORM, validation, auth and conventions, and verify decorator/API names against the installed package versions.**

## Contents
- Module
- Entity
- DTOs (create, update, query, response)
- Service
- Controller
- Unit test
- E2E test
- Global setup reminders

## Module

```ts
// products.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { Product } from './entities/product.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Product])],
  controllers: [ProductsController],
  providers: [ProductsService],
  exports: [ProductsService], // export only what other modules need
})
export class ProductsModule {}
```

## Entity

```ts
// entities/product.entity.ts
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('products')
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ length: 120 })
  name: string;

  @Column('decimal', { precision: 12, scale: 2 })
  price: string; // decimals come back as strings; map in the response DTO

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Index()
  @Column('uuid')
  ownerId: string;

  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
```

## DTOs

```ts
// dto/create-product.dto.ts
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateProductDto {
  @ApiProperty({ maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @IsNotEmpty() @MaxLength(120)
  name: string;

  @ApiProperty({ minimum: 0 })
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0)
  price: number;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;
}

// dto/update-product.dto.ts
import { PartialType } from '@nestjs/swagger';
export class UpdateProductDto extends PartialType(CreateProductDto) {}

// dto/product-query.dto.ts
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class ProductQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  page: number = 1;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit: number = 20;

  @IsOptional() @IsIn(['createdAt', 'name', 'price']) // allow-list sortable columns
  sortBy: 'createdAt' | 'name' | 'price' = 'createdAt';

  @IsOptional() @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'desc';

  @IsOptional() @IsString() @MaxLength(100)
  q?: string;
}

// dto/product-response.dto.ts
import { ApiProperty } from '@nestjs/swagger';
export class ProductResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty() price: number;
  @ApiProperty({ nullable: true }) description: string | null;
  @ApiProperty() createdAt: Date;

  static from(p: Product): ProductResponseDto {
    return { id: p.id, name: p.name, price: Number(p.price), description: p.description, createdAt: p.createdAt };
  }
}
```

## Service

```ts
// products.service.ts
import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import { Product } from './entities/product.entity';

const UNIQUE_VIOLATION = '23505'; // Postgres; adapt per database

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(@InjectRepository(Product) private readonly repo: Repository<Product>) {}

  async create(ownerId: string, dto: CreateProductDto): Promise<ProductResponseDto> {
    try {
      const saved = await this.repo.save(this.repo.create({ ...dto, price: String(dto.price), ownerId }));
      return ProductResponseDto.from(saved);
    } catch (err: any) {
      if (err?.code === UNIQUE_VIOLATION) throw new ConflictException('A product with this name already exists');
      this.logger.error('Failed to create product', err?.stack);
      throw err; // let the global filter turn it into a safe 500
    }
  }

  async findAll(ownerId: string, q: ProductQueryDto) {
    const [rows, total] = await this.repo.findAndCount({
      where: { ownerId, ...(q.q ? { name: ILike(`%${q.q}%`) } : {}) },
      order: { [q.sortBy]: q.order },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return { items: rows.map(ProductResponseDto.from), total, page: q.page, limit: q.limit };
  }

  async findOne(ownerId: string, id: string) {
    const row = await this.repo.findOne({ where: { id, ownerId } }); // ownership scoped
    if (!row) throw new NotFoundException('Product not found');
    return ProductResponseDto.from(row);
  }

  async update(ownerId: string, id: string, dto: UpdateProductDto) {
    const row = await this.repo.findOne({ where: { id, ownerId } });
    if (!row) throw new NotFoundException('Product not found');
    Object.assign(row, { ...dto, ...(dto.price !== undefined && { price: String(dto.price) }) });
    return ProductResponseDto.from(await this.repo.save(row));
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const { affected } = await this.repo.delete({ id, ownerId });
    if (!affected) throw new NotFoundException('Product not found');
  }
}
```

## Controller

```ts
// products.controller.ts
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('products')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)                      // project's auth guard
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateProductDto) {
    return this.products.create(user.id, dto);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: ProductQueryDto) {
    return this.products.findAll(user.id, query);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.findOne(user.id, id);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductDto) {
    return this.products.update(user.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.remove(user.id, id);
  }
}
```

## Unit test

```ts
// products.service.spec.ts
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';

describe('ProductsService', () => {
  let service: ProductsService;
  const repo = { findOne: jest.fn(), save: jest.fn(), create: jest.fn(), delete: jest.fn(), findAndCount: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [ProductsService, { provide: getRepositoryToken(Product), useValue: repo }],
    }).compile();
    service = module.get(ProductsService);
  });

  it('throws NotFound when product is missing or not owned', async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(service.findOne('user-1', 'id-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
```

## E2E test

```ts
// test/products.e2e-spec.ts
import * as request from 'supertest';
// Build the app with the same global pipes/filters as main.ts:
// app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

it('POST /products -> 400 on invalid body', () =>
  request(app.getHttpServer()).post('/products').set(authHeader).send({ name: '', price: -1 }).expect(400));

it('POST /products -> 401 without token', () =>
  request(app.getHttpServer()).post('/products').send({ name: 'A', price: 1 }).expect(401));

it("GET /products/:id -> 404 for another user's product", () =>
  request(app.getHttpServer()).get(`/products/${otherUsersProductId}`).set(authHeader).expect(404));
```

## Global setup reminders (main.ts), recommend, don't silently change

```ts
app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
app.useGlobalFilters(new AllExceptionsFilter());   // safe error shape, logs details
app.use(helmet());
app.enableCors({ origin: allowedOrigins });
```