import { useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import dayjs from "dayjs";
import * as XLSX from "xlsx";
import { FaFileDownload, FaFileImport } from "react-icons/fa";

export default function OfficeReturn({
  user,
  stock,
  getStockValue,
  currentDue,
  allProducts,
}) {
  const [search, setSearch] = useState("");
  const [searchType, setSearchType] = useState("name");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [cart, setCart] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedDate, setSelectedDate] = useState(
    dayjs().format("YYYY-MM-DD")
  );
  const [importFile, setImportFile] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [transferToOutlet, setTransferToOutlet] = useState("");
  const [isInvoiceFromExcel, setIsInvoiceFromExcel] = useState(false);
  const isAdminPanel = !!allProducts;
  const outlets = ["RL Warehouse", "AMD Warehouse", "GVI Warehouse"];

  const isPromoValid = (product) => {
    if (!product.promoStartDate || !product.promoEndDate) return false;
    const today = dayjs();
    const startDate = dayjs(product.promoStartDate);
    const endDate = dayjs(product.promoEndDate);
    return today.isAfter(startDate) && today.isBefore(endDate);
  };

  const getCurrentDP = (product) => {
    const priceLabel = user.pricelabel;
    const outletDP = product.priceList?.[priceLabel]?.dp;
    return isPromoValid(product) ? product.promoDP : outletDP ?? product.dp;
  };

  const getCurrentTP = (product) => {
    const priceLabel = user.pricelabel;
    const outletTP = product.priceList?.[priceLabel]?.tp;
    return isPromoValid(product) ? product.promoTP : outletTP ?? product.tp;
  };

  const handleSearch = async (query) => {
    setSearch(query);
    if (query.length > 2) {
      setIsLoading(true);
      try {
        const response = await axios.get(
          "http://localhost:5000/search-product",
          { params: { search: query, type: searchType } }
        );
        setSearchResults(response.data);
      } catch (error) {
        console.error("Search error:", error);
        toast.error("Failed to search products");
      } finally {
        setIsLoading(false);
      }
    } else {
      setSearchResults([]);
    }
  };

  const addToCart = async (product) => {
    const alreadyAdded = cart.find((item) => item.barcode === product.barcode);
    if (alreadyAdded) {
      toast.error("Already added to cart!");
      return;
    }

    try {
      const encodedOutlet = encodeURIComponent(user.outlet);
      const stockRes = await axios.get(
        `http://localhost:5000/outlet-stock?barcode=${product.barcode}&outlet=${encodedOutlet}`
      );

      const currentStock = stockRes.data?.stock?.currentStock ?? 0;
      const currentStockDP = stockRes.data?.stock?.currentStockValueDP ?? 0;
      const currentStockTP = stockRes.data?.stock?.currentStockValueTP ?? 0;
      const currentDP = getCurrentDP(product);
      const currentTP = getCurrentTP(product);

      setCart((prev) => [
        ...prev,
        {
          ...product,
          openingStock: currentStock,
          officeReturn: 0,
          currentDP,
          currentTP,
          currentStockDP,
          currentStockTP,
          editableDP: currentDP,
          editableTP: currentTP,
          total: 0,
        },
      ]);
      setSearch("");
    } catch (err) {
      console.error("Stock fetch error:", err);
      toast.error("Failed to fetch stock. Please try again.");
    }
  };

  // Excel Import Functions
  const handleFileUpload = (e) => {
    const uploadedFile = e.target.files[0];
    if (!uploadedFile) return;
    setImportFile(uploadedFile);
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

  const processExcelData = async (data) => {
    setImportLoading(true);
    let successCount = 0;
    let errorCount = 0;

    try {
      // Check for invoice number in the first row
      const invoiceFromExcel = data[0]["Invoice No"]?.toString().trim();
      if (invoiceFromExcel) {
        setInvoiceNo(invoiceFromExcel);
        setIsInvoiceFromExcel(true);
      }

      for (const row of data) {
        try {
          // Skip empty rows or instruction rows
          if (!row["Product Name"]) continue;

          // Skip rows with quantity 0
          const returnQty = parseInt(row["Return Quantity"] || 0);
          if (returnQty <= 0) {
            errorCount++;
            continue;
          }

          let product;
          if (isAdminPanel) {
            // Find product in allProducts for admin panel
            product = allProducts.find((p) => p.name === row["Product Name"]);
          } else {
            // API call for non-admin
            const productResponse = await axios.get(
              "http://localhost:5000/search-product",
              {
                params: {
                  search: row["Product Name"],
                  type: "name",
                },
              }
            );
            product = productResponse.data[0];
          }

          if (!product) {
            errorCount++;
            continue;
          }

          const encodedOutlet = encodeURIComponent(user.outlet);
          const stockRes = await axios.get(
            `http://localhost:5000/outlet-stock?barcode=${product.barcode}&outlet=${encodedOutlet}`
          );

          const currentStock = stockRes.data?.stock?.currentStock ?? 0;
          const currentStockDP = stockRes.data?.stock?.currentStockValueDP ?? 0;
          const currentStockTP = stockRes.data?.stock?.currentStockValueTP ?? 0;
          const currentDP = getCurrentDP(product);
          const currentTP = getCurrentTP(product);

          if (returnQty > currentStock) {
            errorCount++;
            toast.error(
              `Insufficient stock for ${product.name}. Available: ${currentStock}`
            );
            continue;
          }

          setCart((prev) => [
            ...prev.filter((item) => item.barcode !== product.barcode),
            {
              ...product,
              openingStock: currentStock,
              officeReturn: returnQty,
              currentDP,
              currentTP,
              currentStockDP,
              currentStockTP,
              editableDP: currentDP,
              editableTP: currentTP,
              total: returnQty * currentDP,
            },
          ]);

          successCount++;
        } catch (error) {
          console.error(`Error processing row:`, error);
          errorCount++;
        }
      }

      if (successCount > 0) {
        toast.success(`Imported ${successCount} products successfully`);
      }
      // if (errorCount > 0) {
      //   toast.error(`Failed to import ${errorCount} products`);
      // }
    } catch (error) {
      console.error("Error processing file:", error);
      toast.error("Failed to process the file");
    } finally {
      setImportLoading(false);
      setImportFile(null);
      document.getElementById("import-file").value = "";
    }
  };

  const handleBulkImport = async () => {
    if (!importFile) {
      toast.error("Please select a file first");
      return;
    }
    try {
      const data = await readExcelFile(importFile);
      await processExcelData(data);
    } catch (error) {
      console.error("Import error:", error);
      toast.error("Failed to import file");
    }
  };

  const downloadDemoFile = () => {
    try {
      let productsToExport = [];

      if (isAdminPanel && allProducts && allProducts.length > 0) {
        // Use allProducts in admin panel
        productsToExport = [
          { "Invoice No": "" }, // Instruction row for invoice
          ...allProducts.map((product) => ({
            "Invoice No": "",
            "Product Name": product.name,
            "Return Quantity": "0",
          })),
        ];
      } else {
        // Fallback to sample data in non-admin
        productsToExport = [
          { "Invoice No": "" },
          {
            "Invoice No": "",
            "Product Name": "Sample Product",
            "Return Quantity": "0",
          },
          {
            "Invoice No": "",
            "Product Name": "Another Product",
            "Return Quantity": "0",
          },
        ];
      }

      const worksheet = XLSX.utils.json_to_sheet(productsToExport);
      // Auto-size columns
      const wscols = [
        { wch: 20 }, // Invoice No
        { wch: 40 }, // Product Name
        { wch: 18 }, // Return Quantity
      ];
      worksheet["!cols"] = wscols;

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Transfer_stock");
      XLSX.writeFile(workbook, "Transfer_stock.xlsx");
    } catch (error) {
      console.error("Error generating template:", error);
      toast.error("Failed to generate template");
    }
  };

  const updateOfficeReturnValue = (barcode, value) => {
    const returnValue = parseInt(value) || 0;
    setCart((prev) =>
      prev.map((item) => {
        if (item.barcode === barcode) {
          // Ensure return quantity doesn't exceed current stock
          const validReturn = Math.min(returnValue, item.openingStock);
          return {
            ...item,
            officeReturn: validReturn,
            total: validReturn * item.editableDP,
          };
        }
        return item;
      })
    );
  };

  const handlePriceChange = (barcode, field, value) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.barcode === barcode) {
          const newValue = parseFloat(value) || 0;
          return {
            ...item,
            [field]: newValue,
            total:
              field === "editableDP"
                ? newValue * item.officeReturn
                : item.total,
          };
        }
        return item;
      })
    );
  };

  const removeFromCart = (barcode) => {
    setCart((prev) => prev.filter((item) => item.barcode !== barcode));
  };

  const handleSubmit = async () => {
    if (cart.length === 0) return toast.error("No products added");
    if (!transferToOutlet) {
      toast.error("Please select a destination outlet");
      return;
    }
    if (
      cart.some(
        (item) =>
          item.officeReturn <= 0 || item.officeReturn > item.openingStock
      )
    ) {
      toast.error("Invalid return quantities");
      return;
    }
    if (!invoiceNo) {
      toast.error("Please provide Invoice no.");
      return;
    }
    setIsSubmitting(true);
    try {
      const requestData = {
        type: "office return",
        invoiceNo: invoiceNo,
        outlet: user.outlet,
        transferToOutlet,
        asm: user.asm,
        rsm: user.rsm,
        zone: user.zone,
        user: user.name,
        userID: user._id,
        date: dayjs(selectedDate).format("YYYY-MM-DD HH:mm:ss"),
        items: cart.map((item) => ({
          barcode: item.barcode,
          qty: item.officeReturn,
          dp: item.editableDP,
          tp: item.editableTP,
        })),
        status: "pending",
      };
      const response = await axios.post(
        "http://localhost:5000/primary-request",
        requestData
      );
      if (response.data.success) {
        toast.success("Transfer request submitted for verification!");
        setCart([]);
        setSearch("");
        setSearchResults([]);
        setInvoiceNo("");
        setTransferToOutlet("");
        setIsInvoiceFromExcel(false);
        getStockValue(user.outlet);
      } else {
        throw new Error("Submission failed");
      }
    } catch (err) {
      console.error("Submission error:", err);
      toast.error("Failed to submit request.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-4 w-full max-w-md mx-auto bg-gray-100 min-h-screen">
      {/* Date & Invoice No */}
      <div className="flex gap-4 bg-white p-4 shadow rounded-lg mb-4 items-center">
        <input
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="text-sm font-semibold border rounded p-1"
          max={dayjs().format("YYYY-MM-DD")}
        />
        <input
          type="text"
          value={invoiceNo}
          onChange={(e) => {
            setInvoiceNo(e.target.value);
            setIsInvoiceFromExcel(false);
          }}
          className="text-sm font-semibold border rounded p-1 w-[160px]"
          placeholder="Invoice No."
          disabled={isInvoiceFromExcel}
          title={isInvoiceFromExcel ? "Invoice No. set from Excel file" : ""}
        />
      </div>
      {/* Transfer To Outlet Dropdown */}
      <div className="bg-white p-4 shadow rounded-lg mb-4">
        <label className="block text-sm font-medium mb-1">Transfer To:</label>
        <select
          value={transferToOutlet}
          onChange={(e) => setTransferToOutlet(e.target.value)}
          className="w-full p-2 border rounded"
          disabled={isSubmitting}
        >
          <option value="">Select Destination Outlet</option>
          {outlets
            .filter((outlet) => outlet !== user.outlet)
            .map((outlet) => (
              <option key={outlet} value={outlet}>
                {outlet}
              </option>
            ))}
        </select>
      </div>

      {/* Import/Export Controls */}
      <div className="flex gap-4 my-4">
        <button
          onClick={downloadDemoFile}
          className="bg-blue-600 hover:bg-blue-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 text-sm"
        >
          <FaFileDownload /> Template
        </button>
        <input
          id="import-file"
          type="file"
          accept=".xlsx, .xls, .csv"
          onChange={handleFileUpload}
          className="hidden"
        />
        <label
          htmlFor="import-file"
          className="bg-green-600 hover:bg-green-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 cursor-pointer text-sm w-full"
        >
          <FaFileImport /> Import
        </label>
        <button
          onClick={handleBulkImport}
          disabled={importLoading || !importFile}
          className="bg-purple-600 hover:bg-purple-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 text-sm disabled:bg-gray-400"
        >
          {importLoading ? "Processing..." : "Add To Cart"}
        </button>
      </div>

      {/* Search Box */}
      <div className="relative mb-4">
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            handleSearch(e.target.value);
          }}
          placeholder="Search product..."
          className="w-full p-2 border rounded-lg"
        />
        <select
          value={searchType}
          onChange={(e) => setSearchType(e.target.value)}
          className="absolute right-[0px] top-[0px] p-[7px] mt-[1px] mr-[1px] bg-white border rounded-lg"
        >
          <option value="name">By Name</option>
          <option value="barcode">By Barcode</option>
        </select>
        {search && (
          <ul className="absolute bg-white w-full border rounded-lg mt-1 shadow">
            {isLoading ? (
              <li className="p-2">Loading...</li>
            ) : (
              searchResults.map((p) => (
                <li
                  key={p._id}
                  onClick={() => addToCart(p)}
                  className="p-2 cursor-pointer hover:bg-gray-200"
                >
                  {p.name} {isPromoValid(p) && "(Promo)"}
                </li>
              ))
            )}
          </ul>
        )}
      </div>

      {/* Office Return Table */}
      <div className="bg-white p-4 shadow rounded-lg mb-4">
        <div className="overflow-x-hidden w-full">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b bg-gray-200 text-xs">
                <th className="p-2 text-left w-1/4">Product</th>
                <th className="p-2 w-[50px] text-center">Stock</th>
                <th className="p-2 w-[70px] text-center">Return</th>
                <th className="p-2 w-[40px] text-center"></th>
              </tr>
            </thead>
            <tbody>
              {cart.map((item) => (
                <tr key={item.barcode} className="border-b text-xs">
                  <td className="p-2 text-left break-words max-w-[100px] whitespace-normal">
                    {item.name}
                  </td>
                  <td className="p-2 text-center">{item.openingStock}</td>
                  <td className="p-1 text-center">
                    <input
                      type="number"
                      value={item.officeReturn}
                      onChange={(e) =>
                        updateOfficeReturnValue(item.barcode, e.target.value)
                      }
                      className="border rounded px-1 py-0.5 text-center text-xs w-full max-w-[50px]"
                      min="0"
                      max={item.openingStock}
                    />
                  </td>
                  <td className="text-center">
                    <button onClick={() => removeFromCart(item.barcode)}>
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

      {/* Overall Total & Submit Button */}
      <div className="flex justify-between items-center bg-white p-4 shadow rounded-lg">
        <span className="text-lg font-bold">
          Total: {cart.reduce((sum, item) => sum + item.officeReturn, 0)} PCS
        </span>
        <button
          onClick={handleSubmit}
          disabled={isSubmitting}
          className="bg-gray-900 text-white px-4 py-2 rounded-lg flex items-center justify-center w-[140px] h-[40px]"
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
