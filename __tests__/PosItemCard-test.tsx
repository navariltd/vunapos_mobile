import { fireEvent, render } from "@testing-library/react-native";

jest.mock("react-native-paper", () => ({
  Text: require("react-native").Text,
}));

import { PosItemCard } from "@/features/pos/components/PosItemCard";
import { PosItemListRow } from "@/features/pos/components/PosItemListRow";

const item = {
  actual_qty: 8,
  image: "/files/item.png",
  is_stock_item: true,
  item_code: "ITEM-001",
  item_name: "Item with image",
  item_tax: { exclusive_tax_rate: 16, inclusive: false },
  rate: 50,
  stock_uom: "Nos",
};

describe("PosItemCard", () => {
  it.each([PosItemCard, PosItemListRow])("displays server gross pricing and a comparable original price", async (Card) => {
    const screen = await render(<Card currency="KES" onAdd={jest.fn()} item={{ ...item, rate: 100,
      price_list_rate: 200, pricing_rule: { kind: "price" },
      item_tax: { tax_rate: 16, gross_rate: 116, exclusive_tax_rate: 16, inclusive: false } }} />);
    expect(screen.getByText("KES\u00a0116.00")).toBeTruthy();
    expect(screen.getByText("KES\u00a0232.00")).toBeTruthy();
  });
  it.each([PosItemCard, PosItemListRow])("shows the authoritative variant range in either view", async (Card) => {
    const onAdd = jest.fn();
    const screen = await render(<Card currency="KES" item={{ ...item, has_variants: true, rate: 0, variant_price_range: { min: 156, max: 300 } }} onAdd={onAdd} />);
    expect(screen.getByText("KES\u00a0156.00 – 300.00")).toBeTruthy();
    expect(screen.queryByText("KES\u00a00.00")).toBeNull();
    expect(screen.queryByText("Excl. · 16%")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Add Item with image"));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ has_variants: true }));
  });
  it("retains real zero-priced items", async () => {
    const screen = await render(<PosItemCard currency="KES" item={{ ...item, rate: 0 }} onAdd={jest.fn()} />);
    expect(screen.getByText("KES\u00a00.00")).toBeTruthy();
    expect(screen.queryByText("Choose options")).toBeNull();
  });
  it("fits the full price on one line instead of splitting its digits", async () => {
    const screen = await render(
      <PosItemCard currency="KES" item={{ ...item, rate: 1300 }} onAdd={jest.fn()} />,
    );
    const price = screen.getByText("KES\u00a01,300.00");
    expect(price.props.numberOfLines).toBe(1);
    expect(price.props.adjustsFontSizeToFit).toBe(true);
  });
  it("shows the supplied image alongside the full catalogue pricing context", async () => {
    const screen = await render(
      <PosItemCard
        currency="KES"
        imageUrl="https://vuna.example.com/files/item.png"
        item={item}
        onAdd={jest.fn()}
      />,
    );

    expect(screen.getByTestId("Item image ITEM-001").props.source).toEqual({
      uri: "https://vuna.example.com/files/item.png",
    });
    expect(screen.getByText("ITEM-001")).toBeTruthy();
    expect(screen.getByText("Excl. · 16%")).toBeTruthy();
    expect(screen.getByText("KES 50.00")).toBeTruthy();
    expect(screen.getByText("8 Nos")).toBeTruthy();
  });

  it("keeps the empty preview free of duplicate text and adds available items", async () => {
    const onAdd = jest.fn();
    const screen = await render(
      <PosItemCard currency="KES" item={item} onAdd={onAdd} />,
    );

    expect(screen.getAllByText("Item with image")).toHaveLength(1);
    expect(screen.queryByTestId("Item image ITEM-001")).toBeNull();
    fireEvent.press(screen.getByLabelText("Add Item with image"));
    expect(onAdd).toHaveBeenCalledWith(item);
  });

  it("marks bundles and leaves their availability to the authoritative cart", async () => {
    const onAdd = jest.fn();
    const screen = await render(
      <PosItemCard
        currency="KES"
        item={{ ...item, actual_qty: 0, is_product_bundle: true }}
        onAdd={onAdd}
      />,
    );

    expect(screen.getByText("Bundle")).toBeTruthy();
    expect(screen.queryByText("Out of stock")).toBeNull();
    fireEvent.press(screen.getByLabelText("Add Item with image"));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ is_product_bundle: true }),
    );
  });

  it("adds from the item text but keeps stock information separate", async () => {
    const onAdd = jest.fn();
    const screen = await render(<PosItemCard currency="KES" item={item} onAdd={onAdd} />);
    await fireEvent.press(screen.getByText(item.item_name));
    expect(onAdd).toHaveBeenCalledTimes(1);
    onAdd.mockClear();
    const stopPropagation = jest.fn();
    await fireEvent.press(screen.getByLabelText("View stock balance details"), { stopPropagation });
    expect(stopPropagation).toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByText("Stock balance")).toBeTruthy();
  });

  it.each([[true,"QSR"],[false,"Out"],[null,"QSR"]] as const)("shows recipe availability %s without displaying the finished stock count",async(available,label)=>{
    const screen=await render(<PosItemCard currency="KES" item={{...item,is_qsr:true,recipe_available:available}}
      menuPresentation={{disabled:false,hint:"Add",detail:null}} onAdd={jest.fn()}/>);
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText("8 Nos")).toBeNull();
  });

  it("shows an adding state that prevents duplicate add actions", async () => {
    const onAdd = jest.fn();
    const screen = await render(
      <PosItemCard currency="KES" isAdding item={item} onAdd={onAdd} />,
    );

    expect(screen.getByLabelText("Adding Item with image")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Adding Item with image"));
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("keeps cached item details visible and attempts adding while offline", async () => {
    const onAdd = jest.fn();
    const screen = await render(
      <PosItemCard currency="KES" isOffline item={item} onAdd={onAdd} />,
    );

    expect(screen.getByText("ITEM-001")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Add Item with image"));
    expect(onAdd).toHaveBeenCalledWith(item);
  });

  it("shows exhausted stock but allows adding it to a Sales Order", async () => {
    const outOfStock = { ...item, actual_qty: 0 };
    const onAdd = jest.fn();
    const screen = await render(
      <PosItemCard currency="KES" ignoreStock item={outOfStock} onAdd={onAdd} />,
    );

    expect(screen.getByText("Out")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Add Item with image"));
    expect(onAdd).toHaveBeenCalledWith(outOfStock);
  });

  it("still blocks exhausted stock for invoices", async () => {
    const onAdd = jest.fn();
    const screen = await render(
      <PosItemCard currency="KES" item={{ ...item, actual_qty: 0 }} onAdd={onAdd} />,
    );

    fireEvent.press(screen.getByLabelText("Add Item with image"));
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(item.item_name));
    expect(onAdd).not.toHaveBeenCalled();
  });
});

it("reuses the catalogue anatomy without selling prices or taxes for stock selection",async()=>{
  const onAdd=jest.fn();
  const screen=await render(<PosItemCard currency="KES" item={{...item,actual_qty:0}} hidePricing ignoreStock onAdd={onAdd}/>);
  expect(screen.getByText("ITEM-001")).toBeTruthy();
  expect(screen.queryByText("Excl. · 16%")).toBeNull();
  expect(screen.queryByText(/50.00/)).toBeNull();
  await fireEvent.press(screen.getByLabelText("Add Item with image"));
  expect(onAdd).toHaveBeenCalledTimes(1);
});
