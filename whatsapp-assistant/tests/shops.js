const SHOPS = {
  Fashion: { name: 'Adunni Fabrics', products: [
    { name: 'Ankara, 6 yards', price: 18000, stock: 12 }, { name: 'Cord lace, 5 yards', price: 45000, stock: 6 },
    { name: 'Adire silk, 4 yards', price: 32000, stock: 8 }, { name: 'Gele headwrap', price: 9500, stock: 3 }] },
  Food: { name: 'Mama Tee Kitchen', products: [
    { name: 'Jollof rice tray', price: 25000, stock: 10 }, { name: 'Egusi soup, 2 litres', price: 16000, stock: 7 },
    { name: 'Small chops pack', price: 4500, stock: 40 }, { name: 'Zobo bottle', price: 1500, stock: 2 }] },
  Beauty: { name: 'Glow by Ife', products: [
    { name: 'Shea butter, 250ml', price: 6000, stock: 20 }, { name: 'Black soap', price: 3500, stock: 25 },
    { name: 'Vitamin C serum', price: 14000, stock: 5 }, { name: 'Hair growth oil', price: 8500, stock: 9 }] },
};
for (const s of Object.values(SHOPS)) Object.assign(s, {
  areas: [{ name: 'Ikeja', fee: 2000 }, { name: 'Yaba', fee: 2500 }, { name: 'Lekki', fee: 4000 }, { name: 'Outside Lagos', fee: 6500 }],
  hours: 'We are open Monday to Saturday, 9am to 7pm. You can order here at any time.',
  location: 'Our shop is in Ikeja, Lagos. We also deliver.',
  returns: 'Tell us within 48 hours if anything is wrong with your order and we will sort it out.',
  delivery: 'Orders go out within one working day.',
});
if (typeof module !== 'undefined') module.exports = SHOPS;
