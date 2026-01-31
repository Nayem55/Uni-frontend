import { useState, useEffect } from "react";
import dayjs from "dayjs";
import axios from "axios";
import toast from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import * as XLSX from "xlsx";
import { FaFileDownload, FaFileImport } from "react-icons/fa";

export default function StockInOut({
  user,
  stock,
  setStock,
  getStockValue,
  allProducts,
}) {
  const [inSearch, setInSearch] = useState("");
  const [outSearch, setOutSearch] = useState("");
  const [searchType, setSearchType] = useState("name");
  const [inCart, setInCart] = useState([]);
  const [outCart, setOutCart] = useState([]);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [partyName, setPartyName] = useState("");
  const [route, setRoute] = useState("");
  const [memo, setMemo] = useState("");
  const [inSearchResults, setInSearchResults] = useState([]);
  const [outSearchResults, setOutSearchResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedDate, setSelectedDate] = useState(dayjs().format("YYYY-MM-DD"));
  const [inImportFile, setInImportFile] = useState(null);
  const [outImportFile, setOutImportFile] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [isInvoiceFromExcel, setIsInvoiceFromExcel] = useState(false);
  const [isPartyFromExcel, setIsPartyFromExcel] = useState(false);
  const [selectedOutlet, setSelectedOutlet] = useState("");
  const [outlets, setOutlets] = useState([]);
  const navigate = useNavigate();
  const isAdminPanel = !!allProducts;
  const isWarehouseUser = !user?.outlet;

  useEffect(() => {
    if (!user) {
      navigate("/login");
    } else if (isWarehouseUser) {
      fetchOutlets();
    }
  }, [user]);

  const fetchOutlets = async () => {
    try {
      const response = await axios.get("http://localhost:5000/get-outlets");
      setOutlets(response.data);
    } catch (error) {
      console.error("Error fetching outlets:", error);
      toast.error("Failed to load outlets");
    }
  };

  const isPromoValid = (product) => {
    if (!product.promoStartDate || !product.promoEndDate) return false;
    const today = dayjs();
    const startDate = dayjs(product.promoStartDate);
    const endDate = dayjs(product.promoEndDate);
    return today.isAfter(startDate) && today.isBefore(endDate);
  };

  const getCurrentTP = (product) => {
    const priceLabel = user.pricelabel;
    const outletTP = product.priceList?.[priceLabel]?.tp;
    return isPromoValid(product) ? product.promoTP : outletTP ?? product.tp;
  };

  const getCurrentDP = (product) => {
    const priceLabel = user.pricelabel;
    const outletDP = product.priceList?.[priceLabel]?.dp;
    return isPromoValid(product) ? product.promoDP : outletDP ?? product.dp;
  };

  const handleSearch = async (query, type) => {
    if (isWarehouseUser && !selectedOutlet) {
      toast.error("Please select an outlet first");
      return;
    }
    if (type === "in") {
      setInSearch(query);
      setInSearchResults([]);
    } else {
      setOutSearch(query);
      setOutSearchResults([]);
    }
    if (query.length > 2) {
      setIsLoading(true);
      try {
        const response = await axios.get("http://localhost:5000/search-product", {
          params: { search: query, type: searchType },
        });
        if (type === "in") {
          setInSearchResults(response.data);
        } else {
          setOutSearchResults(response.data);
        }
      } catch (error) {
        console.error("Error fetching search results:", error);
        toast.error("Failed to search products");
      } finally {
        setIsLoading(false);
      }
    }
  };

  const addToInCart = async (product) => {
    const alreadyAdded = inCart.find((item) => item.barcode === product.barcode);
    if (alreadyAdded) {
      toast.error("Already added to stock in cart!");
      return;
    }
    try {
      const outletToUse = isWarehouseUser ? selectedOutlet : user.outlet;
      const encodedOutlet = encodeURIComponent(outletToUse);
      const stockRes = await axios.get(
        `http://localhost:5000/outlet-stock?barcode=${product.barcode}&outlet=${encodedOutlet}`
      );
      const currentStock = stockRes.data?.stock?.currentStock ?? 0;
      const currentStockDP = stockRes.data?.stock?.currentStockValueDP ?? 0;
      const currentStockTP = stockRes.data?.stock?.currentStockValueTP ?? 0;
      const currentDP = getCurrentDP(product);
      const currentTP = getCurrentTP(product);

      setInCart((prev) => [
        ...prev,
        {
          ...product,
          openingStock: currentStock,
          primary: 1,
          currentDP,
          currentTP,
          currentStockDP,
          currentStockTP,
          editableDP: currentDP,
          editableTP: currentTP,
          total: currentDP,
        },
      ]);
      setInSearch("");
    } catch (err) {
      console.error("Stock fetch error:", err);
      toast.error("Failed to fetch stock. Please try again.");
    }
  };

  const addToOutCart = async (product) => {
    if (isWarehouseUser && !selectedOutlet) {
      toast.error("Please select an outlet first");
      return;
    }
    try {
      const outletToUse = isWarehouseUser ? selectedOutlet : user.outlet;
      const encodedOutlet = encodeURIComponent(outletToUse);
      const stockResponse = await axios.get(
        `http://localhost:5000/outlet-stock?barcode=${product.barcode}&outlet=${encodedOutlet}`
      );
      const outletStock = stockResponse.data?.stock?.currentStock ?? 0;
      const currentTP = getCurrentTP(product);
      const currentDP = getCurrentDP(product);
      const productWithStock = {
        ...product,
        stock: outletStock,
        currentDP,
        currentTP,
        quantity: 1,
      };
      const existingItem = outCart.find((item) => item._id === productWithStock._id);
      if (existingItem) {
        setOutCart(
          outCart.map((item) =>
            item._id === productWithStock._id
              ? { ...item, quantity: item.quantity + 1 }
              : item
          )
        );
      } else {
        setOutCart([...outCart, productWithStock]);
      }
    } catch (error) {
      console.error("Error fetching outlet stock:", error);
      toast.error("Failed to fetch stock. Please try again.");
    }
    setOutSearch("");
    setOutSearchResults([]);
  };

  const updateInQuantity = (barcode, value) => {
    const newValue = parseInt(value) || 0;
    if (newValue < 1) return;
    setInCart((prev) =>
      prev.map((item) =>
        item.barcode === barcode
          ? { ...item, primary: newValue, total: newValue * item.editableDP }
          : item
      )
    );
  };

  const updateOutQuantity = (id, newQuantity) => {
    const item = outCart.find((item) => item._id === id);
    if (!item) return;
    const parsedQuantity = parseInt(newQuantity);
    if (isNaN(parsedQuantity) || parsedQuantity < 1) return;
    setOutCart(
      outCart.map((item) => (item._id === id ? { ...item, quantity: parsedQuantity } : item))
    );
  };

  const removeFromInCart = (barcode) => {
    setInCart((prev) => prev.filter((item) => item.barcode !== barcode));
  };

  const removeFromOutCart = (id) => {
    setOutCart(outCart.filter((item) => item._id !== id));
  };

  const handleInFileUpload = (e) => {
    const uploadedFile = e.target.files[0];
    if (!uploadedFile) return;
    setInImportFile(uploadedFile);
  };

  const handleOutFileUpload = (e) => {
    if (isWarehouseUser && !selectedOutlet) {
      toast.error("Please select an outlet first");
      e.target.value = "";
      return;
    }
    const uploadedFile = e.target.files[0];
    if (!uploadedFile) return;
    setOutImportFile(uploadedFile);
  };

  const readExcelFile = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: "array", cellDates: true });
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          const jsonData = XLSX.utils.sheet_to_json(firstSheet);
          resolve(jsonData);
        } catch (error) {
          reject(error);
        }
      };
      reader.onerror = (error) => reject(error);
      reader.readAsArrayBuffer(file);
    });
  };

  const processInExcelData = async (data) => {
    setImportLoading(true);
    let successCount = 0;
    let errorCount = 0;
    const addedBarcodes = new Set();
    try {
      const invoiceFromExcel = data[0]["Invoice No"]?.toString().trim();
      if (invoiceFromExcel) {
        setInvoiceNo(invoiceFromExcel);
        setIsInvoiceFromExcel(true);
      }
      for (const row of data) {
        if (!row["Barcode"] && !row["Product Name"]) continue;
        const primaryQty = parseInt(row["Primary Quantity"] || 0);
        if (primaryQty <= 0) {
          errorCount++;
          continue;
        }
        let product;
        if (isAdminPanel) {
          product = allProducts.find((p) => {
            const excelName = row["Product Name"]?.toString().trim().toLowerCase();
            const excelBarcode = row["Barcode"]?.toString().trim();
            const dbName = p.name?.toString().trim().toLowerCase();
            const dbBarcode = p.barcode?.toString().trim();
            return (
              (excelBarcode && dbBarcode === excelBarcode) ||
              (excelName && (dbName === excelName && dbBarcode))
            );
          });
        } else {
          const productResponse = await axios.get(
            "http://localhost:5000/search-product",
            {
              params: {
                search: row["Barcode"] || row["Product Name"],
                type: "name",
              },
            }
          );
          product = productResponse.data[0];
        }
        if (!product || addedBarcodes.has(product.barcode)) {
          errorCount++;
          continue;
        }
        addedBarcodes.add(product.barcode);
        const outletToUse = isWarehouseUser ? selectedOutlet : user.outlet;
        const encodedOutlet = encodeURIComponent(outletToUse);
        const stockRes = await axios.get(
          `http://localhost:5000/outlet-stock?barcode=${product.barcode}&outlet=${encodedOutlet}`
        );
        const currentStock = stockRes.data?.stock?.currentStock ?? 0;
        const currentStockDP = stockRes.data?.stock?.currentStockValueDP ?? 0;
        const currentStockTP = stockRes.data?.stock?.currentStockValueTP ?? 0;
        const currentDP = row["DP"] || getCurrentDP(product);
        const currentTP = row["TP"] || getCurrentTP(product);
        setInCart((prev) => [
          ...prev.filter((item) => item.barcode !== product.barcode),
          {
            ...product,
            openingStock: currentStock,
            primary: primaryQty,
            currentDP,
            currentTP,
            currentStockDP,
            currentStockTP,
            editableDP: currentDP,
            editableTP: currentTP,
            total: primaryQty * currentDP,
          },
        ]);
        successCount++;
      }
      if (successCount > 0) {
        toast.success(`Added ${successCount} products to stock in cart.`);
      }
      if (errorCount > 0) {
        toast.error(`Failed to process ${errorCount} rows`);
      }
    } catch (error) {
      console.error("Error processing file:", error);
      toast.error("Failed to process the file");
    } finally {
      setImportLoading(false);
      setInImportFile(null);
      document.getElementById("in-import-file").value = "";
    }
  };

  const processOutExcelData = async (data) => {
    setImportLoading(true);
    let successCount = 0;
    let errorCount = 0;
    try {
      const invoiceFromExcel = data[0]["Invoice No"]?.toString().trim();
      const partyFromExcel = data[0]["Party Name"]?.toString().trim();
      if (invoiceFromExcel) {
        setInvoiceNo(invoiceFromExcel);
        setIsInvoiceFromExcel(true);
      }
      if (partyFromExcel) {
        setPartyName(partyFromExcel);
        setIsPartyFromExcel(true);
      }
      for (const row of data) {
        if (!row["Product Name"]) continue;
        const quantity = parseInt(row["Quantity"] || 0);
        if (quantity <= 0) {
          errorCount++;
          continue;
        }
        let product;
        if (isAdminPanel) {
          product = allProducts.find((p) => p.name === row["Product Name"]);
        } else {
          const productResponse = await axios.get(
            "http://localhost:5000/search-product",
            {
              params: { search: row["Product Name"], type: "name" },
            }
          );
          product = productResponse.data[0];
        }
        if (!product) {
          errorCount++;
          continue;
        }
        const outletToUse = isWarehouseUser ? selectedOutlet : user.outlet;
        const encodedOutlet = encodeURIComponent(outletToUse);
        const stockRes = await axios.get(
          `http://localhost:5000/outlet-stock?barcode=${product.barcode}&outlet=${encodedOutlet}`
        );
        const outletStock = stockRes.data?.stock?.currentStock ?? 0;
        const currentDP = getCurrentDP(product);
        const currentTP = getCurrentTP(product);
        setOutCart((prev) => [
          ...prev.filter((item) => item.barcode !== product.barcode),
          {
            ...product,
            stock: outletStock,
            quantity,
            currentDP,
            currentTP,
          },
        ]);
        successCount++;
      }
      if (successCount > 0) {
        toast.success(`Imported ${successCount} products to stock out cart`);
      }
    } catch (error) {
      console.error("Error processing file:", error);
      toast.error("Failed to process the file");
    } finally {
      setImportLoading(false);
      setOutImportFile(null);
      document.getElementById("out-import-file").value = "";
    }
  };

  const handleInBulkImport = async () => {
    if (!inImportFile) {
      toast.error("Please select a stock in file first");
      return;
    }
    try {
      const data = await readExcelFile(inImportFile);
      await processInExcelData(data);
    } catch (error) {
      console.error("Import error:", error);
      toast.error("Failed to import stock in file");
    }
  };

  const handleOutBulkImport = async () => {
    if (isWarehouseUser && !selectedOutlet) {
      toast.error("Please select an outlet first");
      return;
    }
    if (!outImportFile) {
      toast.error("Please select a stock out file first");
      return;
    }
    try {
      const data = await readExcelFile(outImportFile);
      await processOutExcelData(data);
    } catch (error) {
      console.error("Import error:", error);
      toast.error("Failed to import stock out file");
    }
  };

  const downloadInDemoFile = async () => {
    try {
      let productsToExport = [];
      if (isAdminPanel && allProducts && allProducts.length > 0) {
        productsToExport = [
          { "Invoice No": "" },
          ...allProducts.map((product) => ({
            "Invoice No": "",
            "Product Name": product.name,
            Barcode: product.barcode,
            "Primary Quantity": "0",
          })),
        ];
      } else {
        productsToExport = [
          { "Invoice No": "" },
          {
            "Invoice No": "",
            "Product Name": "Sample Product",
            Barcode: "123456",
            "Primary Quantity": "0",
          },
          {
            "Invoice No": "",
            "Product Name": "Another Product",
            Barcode: "789012",
            "Primary Quantity": "0",
          },
        ];
      }
      const worksheet = XLSX.utils.json_to_sheet(productsToExport);
      const wscols = [
        { wch: 20 }, // Invoice No
        { wch: 40 }, // Product Name
        { wch: 15 }, // Barcode
        { wch: 18 }, // Primary Quantity
      ];
      worksheet["!cols"] = wscols;
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Stock_In");
      XLSX.writeFile(workbook, "Stock_In_Template.xlsx");
    } catch (error) {
      console.error("Error generating template:", error);
      toast.error("Failed to generate stock in template");
    }
  };

  const downloadOutDemoFile = () => {
    try {
      let productsToExport = [];
      if (isAdminPanel && allProducts && allProducts.length > 0) {
        productsToExport = [
          { "Invoice No": "", "Party Name": "" },
          ...allProducts.map((product) => ({
            "Invoice No": "",
            "Party Name": "",
            "Product Name": product.name,
            Quantity: "0",
          })),
        ];
      } else {
        productsToExport = [
          { "Invoice No": "", "Party Name": "" },
          {
            "Invoice No": "",
            "Party Name": "",
            "Product Name": "Sample Product",
            Quantity: "0",
          },
          {
            "Invoice No": "",
            "Party Name": "",
            "Product Name": "Another Product",
            Quantity: "0",
          },
        ];
      }
      const worksheet = XLSX.utils.json_to_sheet(productsToExport);
      const wscols = [
        { wch: 20 }, // Invoice No
        { wch: 30 }, // Party Name
        { wch: 40 }, // Product Name
        { wch: 18 }, // Quantity
      ];
      worksheet["!cols"] = wscols;
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Stock_Out");
      XLSX.writeFile(workbook, "Stock_Out_Template.xlsx");
    } catch (error) {
      console.error("Error generating template:", error);
      toast.error("Failed to generate stock out template");
    }
  };

  const handleSubmit = async () => {
    if (inCart.length === 0 && outCart.length === 0) {
      toast.error("No items selected in either cart");
      return;
    }
    if (!invoiceNo) {
      toast.error("Please provide Invoice no.");
      return;
    }
    if (outCart.length > 0 && !partyName) {
      toast.error("Please provide Party name for stock out");
      return;
    }
    if (isWarehouseUser && !selectedOutlet) {
      toast.error("Please select an outlet first");
      return;
    }
    setIsSubmitting(true);
    try {
      const outletToUse = isWarehouseUser ? selectedOutlet : user.outlet;
      let success = true;

      // Submit Stock In (Primary) request if inCart is not empty
      if (inCart.length > 0) {
        const stockInRequestData = {
          type: "primary",
          invoiceNo,
          outlet: outletToUse,
          asm: user.asm,
          rsm: user.rsm,
          zone: user.zone,
          user: user.name,
          userID: user._id,
          date: dayjs(selectedDate).format("YYYY-MM-DD HH:mm:ss"),
          items: inCart.map((item) => ({
            barcode: item.barcode,
            quantity: item.primary,
            dp: item.editableDP,
            tp: item.editableTP,
            currentStock: item.openingStock,
          })),
        };
        const stockInResponse = await axios.post(
          "http://localhost:5000/primary-request",
          stockInRequestData
        );
        if (!stockInResponse.data.success) {
          success = false;
          toast.error("Failed to submit stock in request.");
        }
      }

      // Submit Stock Out (Secondary) request if outCart is not empty
      if (outCart.length > 0) {
        const stockOutRequestData = {
          type: "secondary",
          invoiceNo,
          partyName,
          outlet: outletToUse,
          asm: user.asm,
          rsm: user.rsm,
          som: user.som,
          zone: user.zone,
          user: user.name,
          userID: user._id,
          date: dayjs(selectedDate).format("YYYY-MM-DD HH:mm:ss"),
          route,
          memo,
          items: outCart.map((item) => ({
            barcode: item.barcode,
            quantity: item.quantity,
            currentStock: item.stock,
            dp: item.currentDP,
            tp: item.currentTP,
          })),
        };
        const stockOutResponse = await axios.post(
          "http://localhost:5000/primary-request",
          stockOutRequestData
        );
        if (!stockOutResponse.data.success) {
          success = false;
          toast.error("Failed to submit stock out request.");
        }
      }

      if (success) {
        toast.success("Stock in/out requests submitted for verification!");
        setInCart([]);
        setOutCart([]);
        setInSearch("");
        setOutSearch("");
        setInSearchResults([]);
        setOutSearchResults([]);
        setInvoiceNo("");
        setPartyName("");
        setRoute("");
        setMemo("");
        setIsInvoiceFromExcel(false);
        setIsPartyFromExcel(false);
        if (!isWarehouseUser) {
          getStockValue(user.outlet);
        }
      } else {
        throw new Error("One or more submissions failed");
      }
    } catch (err) {
      console.error("Submission error:", err);
      toast.error("Failed to submit one or more requests.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-4 w-full max-w-6xl mx-auto bg-gray-100 min-h-screen">
      <div className="flex justify-between bg-white p-4 shadow rounded-lg mb-4 items-center">
        <input
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="text-sm font-semibold border rounded p-1"
          max={dayjs().format("YYYY-MM-DD")}
        />
        {isWarehouseUser && (
          <select
            value={selectedOutlet}
            onChange={(e) => setSelectedOutlet(e.target.value)}
            className="ml-2 text-sm font-semibold border rounded p-1"
          >
            <option value="">Select Outlet</option>
            {outlets.map((outlet) => (
              <option key={outlet} value={outlet}>
                {outlet}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex justify-between gap-4 mb-4">
        <div className="flex justify-between bg-white p-4 shadow rounded-lg items-center flex-1">
          <input
            type="text"
            value={invoiceNo}
            onChange={(e) => {
              setInvoiceNo(e.target.value);
              setIsInvoiceFromExcel(false);
            }}
            className="text-sm font-semibold border rounded p-1 w-full"
            placeholder="Invoice No."
            title={isInvoiceFromExcel ? "Invoice No. set from Excel file" : ""}
          />
        </div>
        <div className="flex justify-between bg-white p-4 shadow rounded-lg items-center flex-1">
          <input
            type="text"
            value={partyName}
            onChange={(e) => {
              setPartyName(e.target.value);
              setIsPartyFromExcel(false);
            }}
            className="text-sm font-semibold border rounded p-1 w-full"
            placeholder="Party Name"
            title={isPartyFromExcel ? "Party Name set from Excel file" : ""}
          />
        </div>
      </div>

      <div className="flex gap-4">
        {/* Stock In Section */}
        <div className="w-1/2">
          <h2 className="text-lg font-bold mb-4">Stock In</h2>
          <div className="flex gap-4 my-4">
            <button
              onClick={downloadInDemoFile}
              className="bg-blue-600 hover:bg-blue-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 text-sm"
            >
              <FaFileDownload /> Template
            </button>
            <input
              id="in-import-file"
              type="file"
              accept=".xlsx, .xls, .csv"
              onChange={handleInFileUpload}
              className="hidden"
            />
            <label
              htmlFor="in-import-file"
              className="bg-green-600 hover:bg-green-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 cursor-pointer text-sm"
            >
              <FaFileImport /> Import
            </label>
            <button
              onClick={handleInBulkImport}
              disabled={importLoading || !inImportFile}
              className="bg-purple-600 hover:bg-purple-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 text-sm disabled:bg-gray-400"
            >
              {importLoading ? "Processing..." : "Add To Cart"}
            </button>
          </div>
          <div className="relative mb-4">
            <input
              type="text"
              value={inSearch}
              onChange={(e) => handleSearch(e.target.value, "in")}
              placeholder="Search product for stock in..."
              className="w-full p-2 border rounded-lg"
              disabled={isWarehouseUser && !selectedOutlet}
            />
            <select
              value={searchType}
              onChange={(e) => setSearchType(e.target.value)}
              className="absolute right-[0px] top-[0px] p-[7px] mt-[1px] mr-[1px] bg-white border rounded-lg"
            >
              <option value="name">By Name</option>
              <option value="barcode">By Barcode</option>
            </select>
            {inSearch && (
              <ul className="absolute bg-white w-full border rounded-lg mt-1 shadow z-10">
                {isLoading ? (
                  <li className="p-2">Loading...</li>
                ) : (
                  inSearchResults.map((p) => (
                    <li
                      key={p._id}
                      onClick={() => addToInCart(p)}
                      className="p-2 cursor-pointer hover:bg-gray-200"
                    >
                      {p.name} {isPromoValid(p) && "(Promo)"}
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
          <div className="bg-white p-4 shadow rounded-lg mb-4">
            <div className="overflow-x-hidden w-full">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b bg-gray-200 text-xs">
                    <th className="p-2 text-left w-1/3">Product</th>
                    <th className="p-2 w-[60px] text-center">Stock</th>
                    <th className="p-2 w-[60px] text-center">Primary</th>
                    <th className="p-2 w-[40px] text-center"></th>
                  </tr>
                </thead>
                <tbody>
                  {inCart.map((item) => (
                    <tr key={item.barcode} className="border-b text-xs">
                      <td className="p-2 text-left break-words max-w-[120px] whitespace-normal">
                        {item.name}
                      </td>
                      <td className="p-2 text-center">{item.openingStock}</td>
                      <td className="p-1 text-center">
                        <input
                          type="number"
                          value={item.primary}
                          onChange={(e) => updateInQuantity(item.barcode, e.target.value)}
                          className="border rounded px-1 py-0.5 text-center text-xs w-full max-w-[50px]"
                        />
                      </td>
                      <td className="text-center">
                        <button onClick={() => removeFromInCart(item.barcode)}>
                          <svg
                            className="w-4 h-4 mx-auto"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 448 512"
                          >
                            <path
                              fill="#FD0032"
                              d="M135.2 17.7L128 32 32 32C14.3 32 0 46.3 0 64S14.3 96 32 96l384 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-96 0-7.2-14.3C307.4 6.8 296.3 0 284.2 0L163.8 0c-12.1 0-23.2 6.8-28.6 17.7zM416 128L32 128 53.2 467c1.6 25.3 22.6 45 47.9 45l245.8 0c25.3 0 46.3-19.7 47.9-45L416 128z"
                            />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="bg-white p-4 shadow rounded-lg mb-4">
            <span className="text-lg font-bold">
              Total: {inCart.reduce((sum, item) => sum + item.primary, 0)} PCS
            </span>
          </div>
        </div>

        {/* Stock Out Section */}
        <div className="w-1/2">
          <h2 className="text-lg font-bold mb-4">Stock Out</h2>
          <div className="flex gap-4 my-4">
            <button
              onClick={downloadOutDemoFile}
              className="bg-blue-600 hover:bg-blue-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 text-sm"
            >
              <FaFileDownload /> Template
            </button>
            <input
              id="out-import-file"
              type="file"
              accept=".xlsx, .xls, .csv"
              onChange={handleOutFileUpload}
              className="hidden"
            />
            <label
              htmlFor="out-import-file"
              className="bg-green-600 hover:bg-green-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 cursor-pointer text-sm"
            >
              <FaFileImport /> Import
            </label>
            <button
              onClick={handleOutBulkImport}
              disabled={importLoading || !outImportFile || (isWarehouseUser && !selectedOutlet)}
              className="bg-purple-600 hover:bg-purple-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 text-sm disabled:bg-gray-400"
            >
              {importLoading ? "Processing..." : "Add To Cart"}
            </button>
          </div>
          <div className="relative mb-4">
            <input
              type="text"
              value={outSearch}
              onChange={(e) => handleSearch(e.target.value, "out")}
              placeholder="Search product for stock out..."
              className="w-full p-2 border rounded-lg"
              disabled={isWarehouseUser && !selectedOutlet}
            />
            <select
              value={searchType}
              onChange={(e) => setSearchType(e.target.value)}
              className="absolute right-[0px] top-[0px] p-[7px] mt-[1px] mr-[1px] bg-white border rounded-lg"
            >
              <option value="name">By Name</option>
              <option value="barcode">By Barcode</option>
            </select>
            {outSearch && (
              <ul className="absolute bg-white w-full border rounded-lg mt-1 shadow z-10">
                {isLoading ? (
                  <li className="p-2">Loading...</li>
                ) : (
                  outSearchResults.map((p) => (
                    <li
                      key={p._id}
                      onClick={() => addToOutCart(p)}
                      className="p-2 cursor-pointer hover:bg-gray-200"
                    >
                      {p.name} {isPromoValid(p) && "(Promo)"}
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
          <div className="bg-white p-4 shadow rounded-lg mb-4">
            <div className="overflow-x-hidden w-full">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b bg-gray-200 text-xs">
                    <th className="p-2 text-left w-1/3">Product</th>
                    <th className="p-2 w-[60px] text-center">Stock</th>
                    <th className="p-2 w-[60px] text-center">Quantity</th>
                    <th className="p-2 w-[40px] text-center"></th>
                  </tr>
                </thead>
                <tbody>
                  {outCart.map((item) => (
                    <tr key={item._id} className="border-b text-xs">
                      <td className="p-2 text-left break-words max-w-[120px] whitespace-normal">
                        {item.name}
                      </td>
                      <td className="p-2 text-center">{item.stock}</td>
                      <td className="p-2 text-center">
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={(e) => updateOutQuantity(item._id, e.target.value)}
                          className="w-full p-1 border rounded text-center"
                        />
                      </td>
                      <td className="text-center">
                        <button onClick={() => removeFromOutCart(item._id)}>
                          <svg
                            className="w-4 h-4 mx-auto"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 448 512"
                          >
                            <path
                              fill="#FD0032"
                              d="M135.2 17.7L128 32 32 32C14.3 32 0 46.3 0 64S14.3 96 32 96l384 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-96 0-7.2-14.3C307.4 6.8 296.3 0 284.2 0L163.8 0c-12.1 0-23.2 6.8-28.6 17.7zM416 128L32 128 53.2 467c1.6 25.3 22.6 45 47.9 45l245.8 0c25.3 0 46.3-19.7 47.9-45L416 128z"
                            />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="bg-white p-4 shadow rounded-lg mb-4">
            <span className="text-lg font-bold">
              Total: {outCart.reduce((sum, item) => sum + item.quantity, 0)} PCS
            </span>
          </div>
        </div>
      </div>

      <div className="flex justify-between items-center bg-white p-4 shadow rounded-lg">
        <span className="text-lg font-bold">
          Combined Total: {inCart.reduce((sum, item) => sum + item.primary, 0) + outCart.reduce((sum, item) => sum + item.quantity, 0)} PCS
        </span>
        <button
          onClick={handleSubmit}
          disabled={isSubmitting || (isWarehouseUser && !selectedOutlet)}
          className="bg-gray-900 text-white px-4 py-2 rounded-lg flex items-center justify-center w-[140px] h-[40px] disabled:bg-gray-400"
        >
          {isSubmitting ? (
            <svg
              className="animate-spin h-5 w-5 text-white"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              ></circle>
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              ></path>
            </svg>
          ) : (
            "Submit"
          )}
        </button>
      </div>
    </div>
  );
}