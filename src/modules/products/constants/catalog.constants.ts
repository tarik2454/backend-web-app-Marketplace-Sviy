import { resolve } from 'node:path';

export const MAX_PRODUCT_IMAGES = 5;
export const MAX_PRODUCT_IMAGE_SIZE_BYTES = 2 * 1024 * 1024;
export const CLOUDINARY_PRODUCT_FOLDER = 'backend-web-app-Marketplace-Sviy';
export function getProductUploadDirectory(): string {
  return resolve(
    process.env.CATALOG_UPLOAD_DIR ??
      resolve(process.cwd(), 'uploads', 'catalog'),
  );
}

export const PRODUCT_IMAGE_CONTENT_TYPES = ['image/jpeg', 'image/png'] as const;

export const PRODUCT_AVAILABILITIES = ['available', 'order'] as const;
export const PRODUCT_STATUSES = ['active', 'archived', 'deleted'] as const;
export const DELIVERY_METHODS = ['pickup', 'nova_post', 'courier'] as const;
export const PAYMENT_METHODS = ['card', 'cash'] as const;
export const PRODUCT_ORDERINGS = [
  '-created_at',
  'created_at',
  'price',
  '-price',
] as const;

export interface CategorySeed {
  id: number;
  name: string;
  parentId: number | null;
  sortOrder: number;
}

/** Stable category IDs let adverts keep their category when labels are edited. */
export const CATEGORY_SEEDS: readonly CategorySeed[] = [
  { id: 1, name: 'Фрукти, ягоди та овочі', parentId: null, sortOrder: 1 },
  { id: 101, name: 'Овочі', parentId: 1, sortOrder: 1 },
  { id: 1001, name: 'Помідори', parentId: 101, sortOrder: 1 },
  { id: 1002, name: 'Огірки', parentId: 101, sortOrder: 2 },
  { id: 1003, name: 'Картопля', parentId: 101, sortOrder: 3 },
  { id: 1004, name: 'Коренеплоди', parentId: 101, sortOrder: 4 },
  { id: 102, name: 'Фрукти', parentId: 1, sortOrder: 2 },
  { id: 1011, name: 'Яблука', parentId: 102, sortOrder: 1 },
  { id: 1012, name: 'Груші', parentId: 102, sortOrder: 2 },
  { id: 1013, name: 'Кісточкові фрукти', parentId: 102, sortOrder: 3 },
  { id: 103, name: 'Ягоди', parentId: 1, sortOrder: 3 },
  { id: 1021, name: 'Полуниця', parentId: 103, sortOrder: 1 },
  { id: 1022, name: 'Малина', parentId: 103, sortOrder: 2 },
  { id: 1023, name: 'Чорниця та лохина', parentId: 103, sortOrder: 3 },

  { id: 2, name: 'Кулінарія', parentId: null, sortOrder: 2 },
  { id: 201, name: 'Готові страви', parentId: 2, sortOrder: 1 },
  { id: 2001, name: 'Перші страви', parentId: 201, sortOrder: 1 },
  { id: 2002, name: 'Основні страви', parentId: 201, sortOrder: 2 },
  { id: 202, name: 'Домашні заготовки', parentId: 2, sortOrder: 2 },

  { id: 3, name: 'Випічка', parentId: null, sortOrder: 3 },
  { id: 301, name: 'Хліб', parentId: 3, sortOrder: 1 },
  { id: 302, name: 'Пироги та випічка', parentId: 3, sortOrder: 2 },
  { id: 303, name: 'Печиво та десерти', parentId: 3, sortOrder: 3 },

  { id: 4, name: 'Мед та продукти бджільництва', parentId: null, sortOrder: 4 },
  { id: 401, name: 'Мед', parentId: 4, sortOrder: 1 },
  { id: 402, name: 'Інші продукти бджільництва', parentId: 4, sortOrder: 2 },

  { id: 5, name: "М'ясо та м'ясні вироби", parentId: null, sortOrder: 5 },
  { id: 501, name: "Свіже м'ясо", parentId: 5, sortOrder: 1 },
  { id: 502, name: "Домашні м'ясні вироби", parentId: 5, sortOrder: 2 },

  { id: 6, name: 'Молочна продукція', parentId: null, sortOrder: 6 },
  {
    id: 601,
    name: 'Молоко та кисломолочні продукти',
    parentId: 6,
    sortOrder: 1,
  },
  { id: 602, name: 'Сири та масло', parentId: 6, sortOrder: 2 },

  { id: 7, name: 'Риба та морепродукти', parentId: null, sortOrder: 7 },
  { id: 701, name: 'Річкова риба', parentId: 7, sortOrder: 1 },
  { id: 702, name: 'Морська риба та морепродукти', parentId: 7, sortOrder: 2 },

  { id: 8, name: 'Яйця та птиця', parentId: null, sortOrder: 8 },
  { id: 801, name: 'Яйця', parentId: 8, sortOrder: 1 },
  { id: 802, name: 'М’ясо птиці', parentId: 8, sortOrder: 2 },

  { id: 9, name: 'Зернові та бобові', parentId: null, sortOrder: 9 },
  { id: 901, name: 'Крупи та борошно', parentId: 9, sortOrder: 1 },
  { id: 902, name: 'Квасоля, горох та сочевиця', parentId: 9, sortOrder: 2 },

  { id: 10, name: 'Горіхи та сухофрукти', parentId: null, sortOrder: 10 },
  { id: 1001_1, name: 'Горіхи', parentId: 10, sortOrder: 1 },
  { id: 1002_1, name: 'Сухофрукти', parentId: 10, sortOrder: 2 },

  { id: 11, name: 'Консервовані продукти', parentId: null, sortOrder: 11 },
  {
    id: 1101,
    name: 'Овочеві та фруктові консерви',
    parentId: 11,
    sortOrder: 1,
  },
  { id: 1102, name: 'Варення та джеми', parentId: 11, sortOrder: 2 },

  { id: 12, name: 'Напої', parentId: null, sortOrder: 12 },
  { id: 1201, name: 'Соки та компоти', parentId: 12, sortOrder: 1 },
  { id: 1202, name: 'Інші безалкогольні напої', parentId: 12, sortOrder: 2 },
] as const;
