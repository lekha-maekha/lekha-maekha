export interface Shop {
  id: string; slug: string; name: string; phone: string | null; promptpay: string | null;
  bank_name: string | null; bank_account: string | null; bank_account_name: string | null;
  logo_url: string | null; allow_ship: boolean; allow_pickup: boolean; ship_fee: number;
  free_ship_min: number | null; note: string | null; open: boolean;
}
export interface Product {
  id: string; shop_id?: string; name: string; price: number; stock: number | null;
  image_url: string | null; detail: string | null; active?: boolean; sort?: number;
}
export interface OrderItem { product_id: string; name: string; price: number; qty: number; amount: number }
export type OrderStatus = 'pending' | 'slip' | 'paid' | 'shipped' | 'cancelled';
export interface Order {
  id: string; no: number; token: string; customer_name: string; phone: string; address: string | null;
  delivery: 'ship' | 'pickup'; note: string | null; items: OrderItem[]; subtotal: number; ship_fee: number;
  total: number; status: OrderStatus; slip_path: string | null; slip_at: string | null; tracking: string | null;
  paid_at: string | null; shipped_at: string | null; created_at: string;
}
export interface PublicShop extends Shop { products: Product[] }
