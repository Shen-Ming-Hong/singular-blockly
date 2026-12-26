# More blocks for board `cyberbrick`

### cyberbrick_wifi_connect
statement. Connect WiFi SSID ? Password ? - Connect to specified WiFi network
inputs: PASSWORD (value String), SSID (value String)
`{"type":"cyberbrick_wifi_connect","inputs":{"SSID":{"shadow":{"type":"text","fields":{"TEXT":"WiFi_Name"}}},"PASSWORD":{"shadow":{"type":"text","fields":{"TEXT":"password"}}}}}`

### cyberbrick_wifi_disconnect
statement. Disconnect WiFi - Disconnect from current WiFi network
`{"type":"cyberbrick_wifi_disconnect"}`

### cyberbrick_wifi_get_ip
value String. Get IP address - Get current IP address
`{"type":"cyberbrick_wifi_get_ip"}`

### cyberbrick_wifi_is_connected
value Boolean. WiFi connected? - Check if WiFi is connected
`{"type":"cyberbrick_wifi_is_connected"}`

### lists_create_with
value Array. create list with ? ? ? - Create a list with any number of items.
inputs: ADD0 (value), ADD1 (value), ADD2 (value)
`{"type":"lists_create_with","extraState":{"itemCount":3}}`

### lists_getIndex
value. in list ? get # ? - Returns the item at the specified position in a list.  #1 is the first item.
inputs: AT (value Number), VALUE (value Array)
fields: MODE = GET | GET_REMOVE | REMOVE; WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"lists_getIndex","fields":{"MODE":"GET","WHERE":"FROM_START"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### lists_getSublist
value Array. in list ? get sub-list from # ? to # ? - Creates a copy of the specified portion of a list.
inputs: AT1 (value Number), AT2 (value Number), LIST (value Array)
fields: WHERE1 = FIRST | FROM_END | FROM_START; WHERE2 = FROM_END | FROM_START | LAST
`{"type":"lists_getSublist","fields":{"WHERE1":"FROM_START","WHERE2":"FROM_START"},"inputs":{"LIST":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### lists_indexOf
value Number. in list ? find first occurrence of item ? - Returns the index of the first/last occurrence of the item in the list. Returns 0 if item is not found.
inputs: FIND (value), VALUE (value Array)
fields: END = FIRST | LAST
`{"type":"lists_indexOf","fields":{"END":"FIRST"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### lists_isEmpty
value Boolean. ? is empty - Returns true if the list is empty.
inputs: VALUE (value String|Array)
`{"type":"lists_isEmpty"}`

### lists_length
value Number. length of ? - Returns the length of a list.
inputs: VALUE (value String|Array)
`{"type":"lists_length"}`

### lists_repeat
value Array. create list with item ? repeated ? times - Creates a list consisting of the given value repeated the specified number of times.
inputs: ITEM (value), NUM (value Number)
`{"type":"lists_repeat","inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":5}}}}}`

### lists_reverse
value Array. reverse ? - Reverse a copy of a list.
inputs: LIST (value Array)
`{"type":"lists_reverse"}`

### lists_setIndex
statement. in list ? set # ? as ? - Sets the item at the specified position in a list.  #1 is the first item.
inputs: AT (value Number), LIST (value Array), TO (value)
fields: MODE = INSERT | SET; WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"lists_setIndex","fields":{"MODE":"SET","WHERE":"FROM_START"},"inputs":{"LIST":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### lists_sort
value Array. sort numeric ascending ? - Sort a copy of a list.
inputs: LIST (value Array)
fields: DIRECTION = -1 | 1; TYPE = IGNORE_CASE | NUMERIC | TEXT
`{"type":"lists_sort","fields":{"TYPE":"NUMERIC","DIRECTION":"1"}}`

### lists_split
value Array. make list from text ? delimiter ? - Split text into a list of texts, breaking at each delimiter.
inputs: DELIM (value String), INPUT (value String)
fields: MODE = JOIN | SPLIT
`{"type":"lists_split","extraState":{"mode":"SPLIT"},"fields":{"MODE":"SPLIT"},"inputs":{"DELIM":{"shadow":{"type":"text","fields":{"TEXT":","}}}}}`

### logic_null
value. null - Returns null.
`{"type":"logic_null"}`

### math_atan2
value Number. atan2 of X: ? Y: ? - Return the arctangent of point (X, Y) in degrees from -180 to 180.
inputs: X (value Number), Y (value Number)
`{"type":"math_atan2","inputs":{"X":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"Y":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### math_constant
value Number. π - Return one of the common constants: π (3.141…), e (2.718…), φ (1.618…), sqrt(2) (1.414…), sqrt(½) (0.707…), or ∞ (infinity).
fields: CONSTANT = E | GOLDEN_RATIO | INFINITY | PI | SQRT1_2 | SQRT2
`{"type":"math_constant","fields":{"CONSTANT":"PI"}}`

### math_number_property
value Boolean. ? is even - Check if a number is an even, odd, prime, whole, positive, negative, or if it is divisible by certain number. Returns true or false.
inputs: NUMBER_TO_CHECK (value Number)
fields: PROPERTY = DIVISIBLE_BY | EVEN | NEGATIVE | ODD | POSITIVE | PRIME | WHOLE
`{"type":"math_number_property","extraState":"<mutation divisor_input=\"false\"></mutation>","fields":{"PROPERTY":"EVEN"},"inputs":{"NUMBER_TO_CHECK":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### math_on_list
value Number. sum of list ? - Return the sum of all the numbers in the list.
inputs: LIST (value Array)
fields: OP = AVERAGE | MAX | MEDIAN | MIN | MODE | RANDOM | STD_DEV | SUM
`{"type":"math_on_list","extraState":"<mutation op=\"SUM\"></mutation>","fields":{"OP":"SUM"}}`

### math_trig
value Number. sin ? - Return the sine of a degree (not radian).
inputs: NUM (value Number)
fields: OP = ACOS | ASIN | ATAN | COS | SIN | TAN
`{"type":"math_trig","fields":{"OP":"SIN"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":45}}}}}`

### rc_get_joystick
value Number. RC joystick L1 - Read remote joystick value (0-4095), 2048 is center
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"rc_get_joystick","fields":{"CHANNEL":"0"}}`

### rc_get_joystick_mapped
value Number. RC joystick L1 map to ? ~ ? - Read remote joystick and map to specified range
inputs: MAX (value Number), MIN (value Number)
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"rc_get_joystick_mapped","fields":{"CHANNEL":"0"},"inputs":{"MIN":{"shadow":{"type":"math_number","fields":{"NUM":-100}}},"MAX":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### rc_is_button_pressed
value Boolean. RC button K1 pressed? - Check if remote button is pressed
fields: BUTTON = 0 | 1 | 2 | 3
`{"type":"rc_is_button_pressed","fields":{"BUTTON":"0"}}`

### rc_is_connected
value Boolean. RC connected? - Check if data received within 1500ms
`{"type":"rc_is_connected"}`

### rc_master_init
statement. Initialize RC transmitter Pair ID ? Channel 1 - Initialize RC transmitter with pair ID (1-255) and channel (1-11). Channel note: if both devices connect to the same Wi-Fi, RC uses the Wi-Fi channel; if neither has Wi-Fi, RC uses the configured channel.
inputs: PAIR_ID (value Number)
fields: CHANNEL = number from 1 up to 11
`{"type":"rc_master_init","fields":{"CHANNEL":1},"inputs":{"PAIR_ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### rc_send
statement. Send RC data - Read X12 joystick/button data and send to receiver
`{"type":"rc_send"}`

### rc_slave_init
statement. Initialize RC receiver Pair ID ? Channel 1 - Initialize RC receiver with pair ID (1-255) and channel (1-11). Channel note: if both devices connect to the same Wi-Fi, RC uses the Wi-Fi channel; if neither has Wi-Fi, RC uses the configured channel.
inputs: PAIR_ID (value Number)
fields: CHANNEL = number from 1 up to 11
`{"type":"rc_slave_init","fields":{"CHANNEL":1},"inputs":{"PAIR_ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### rc_wait_connection
statement. Wait for pairing up to 30 seconds - Wait for transmitter connection, LED flashes blue, continues after timeout
fields: TIMEOUT = number from 1 up to 60
`{"type":"rc_wait_connection","fields":{"TIMEOUT":30}}`

### text_append
statement. to item append text ? - Append some text to variable "item".
inputs: TEXT (value)
`{"type":"text_append","fields":{"VAR":{"id":"your-variable-id"}},"inputs":{"TEXT":{"shadow":{"type":"text"}}}}`

### text_charAt
value String. in text ? get letter # ? - Returns the letter at the specified position.  #1 is the first item.
inputs: AT (value Number), VALUE (value String)
fields: WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"text_charAt","extraState":"<mutation at=\"true\"></mutation>","fields":{"WHERE":"FROM_START"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### text_count
value Number. count ? in ? - Count how many times some text occurs within some other text.
inputs: SUB (value String), TEXT (value String)
`{"type":"text_count","inputs":{"SUB":{"shadow":{"type":"text"}},"TEXT":{"shadow":{"type":"text"}}}}`

### text_getSubstring
value String. in text ? get substring from letter # ? to letter # ? - Returns a specified portion of the text.
inputs: AT1 (value Number), AT2 (value Number), STRING (value String)
fields: WHERE1 = FIRST | FROM_END | FROM_START; WHERE2 = FROM_END | FROM_START | LAST
`{"type":"text_getSubstring","extraState":"<mutation at1=\"true\" at2=\"true\"></mutation>","fields":{"WHERE1":"FROM_START","WHERE2":"FROM_START"},"inputs":{"STRING":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### text_indexOf
value Number. in text ? find first occurrence of text ? - Returns the index of the first/last occurrence of the first text in the second text. Returns 0 if text is not found.
inputs: FIND (value String), VALUE (value String)
fields: END = FIRST | LAST
`{"type":"text_indexOf","fields":{"END":"FIRST"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}},"FIND":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_isEmpty
value Boolean. ? is empty - Returns true if the provided text is empty.
inputs: VALUE (value String|Array)
`{"type":"text_isEmpty","inputs":{"VALUE":{"shadow":{"type":"text","fields":{"TEXT":""}}}}}`

### text_length
value Number. length of ? - Returns the number of letters (including spaces) in the provided text.
inputs: VALUE (value String|Array)
`{"type":"text_length","inputs":{"VALUE":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_prompt_ext
value String. prompt for text with message ? - Prompt for user for some text.
inputs: TEXT (value)
fields: TYPE = NUMBER | TEXT
`{"type":"text_prompt_ext","extraState":"<mutation type=\"TEXT\"></mutation>","fields":{"TYPE":"TEXT"},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_reverse
value String. reverse ? - Reverses the order of the characters in the text.
inputs: TEXT (value String)
`{"type":"text_reverse","inputs":{"TEXT":{"shadow":{"type":"text"}}}}`
