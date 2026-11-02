import { checkCart } from "../../../services/catalog-cart-check.service";
import { createCartCheckHandler } from "../../../services/catalog-cart-check.handler";

export default createCartCheckHandler((lines) => checkCart(useDb(), lines));
