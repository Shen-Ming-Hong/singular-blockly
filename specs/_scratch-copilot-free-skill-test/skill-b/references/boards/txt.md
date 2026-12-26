# Blocks for board `txt`

Every legal block for this board. Copy the JSON line, then change only listed fields and inputs.

## functions

### arduino_function
root. Create Function myFunction : ?
inputs: STACK (statements)
`{"type":"arduino_function","extraState":{"version":1,"arguments":[],"argumentTypes":[]},"fields":{"NAME":"myFunction"}}`

### arduino_function_call
statement. Call myFunction — Call a custom function
`{"type":"arduino_function_call","extraState":{"version":1,"name":"myFunction","arguments":[],"argumentTypes":[]}}`

## loops

### controls_duration
statement. Repeat for time 1000 milliseconds do ? — Repeat the blocks inside for the specified time
inputs: DO (statements), DURATION (value Number)
`{"type":"controls_duration","inputs":{"DURATION":{"shadow":{"type":"math_number","fields":{"NUM":1000}}}}}`

### controls_for
statement. count with i from ? to ? by ? do ? — Count from the start number to the end number by the specified interval.
inputs: BY (value Number), DO (statements), FROM (value Number), TO (value Number)
`{"type":"controls_for","fields":{"VAR":{"name":"i","type":""}},"inputs":{"FROM":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"TO":{"shadow":{"type":"math_number","fields":{"NUM":10}}},"BY":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### controls_forEach
statement. for each item i in list ? do ? — For each item in a list, set the variable 'i' to the item, and then do some statements.
inputs: DO (statements), LIST (value Array)
`{"type":"controls_forEach","fields":{"VAR":{"name":"i","type":""}}}`

### controls_forever
statement. repeat forever ? — Keep repeating the blocks inside until the program stops.
inputs: DO (statements)
`{"type":"controls_forever"}`

### controls_repeat_ext
statement. repeat ? times do ? — Repeat some statements several times.
inputs: DO (statements), TIMES (value Number)
`{"type":"controls_repeat_ext","inputs":{"TIMES":{"shadow":{"type":"math_number","fields":{"NUM":10}}}}}`

### controls_whileUntil
statement. repeat while ? do ? — While a value is true, then do some statements.
inputs: BOOL (value Boolean), DO (statements)
fields: MODE = UNTIL | WHILE
`{"type":"controls_whileUntil","fields":{"MODE":"WHILE"}}`

### singular_flow_statements
statement. break out of loop — Break out of the loop or continue with the next iteration.
fields: FLOW = BREAK | CONTINUE
`{"type":"singular_flow_statements","fields":{"FLOW":"BREAK"}}`

## logic

### controls_if
statement. if ? then ? — If a value is true, then do some statements.
inputs: DO0 (statements), IF0 (value Boolean)
`{"type":"controls_if"}`

### logic_boolean
value:Boolean. true — Returns either true or false.
fields: BOOL = FALSE | TRUE
`{"type":"logic_boolean","fields":{"BOOL":"TRUE"}}`

### logic_compare
value:Boolean. ? = ? — Return true if both inputs equal each other.
inputs: A (value), B (value)
fields: OP = EQ | GT | GTE | LT | LTE | NEQ
`{"type":"logic_compare","fields":{"OP":"EQ"}}`

### logic_negate
value:Boolean. not ? — Returns true if the input is false. Returns false if the input is true.
inputs: BOOL (value Boolean)
`{"type":"logic_negate"}`

### logic_null
value. null — Returns null.
`{"type":"logic_null"}`

### logic_operation
value:Boolean. ? and ? — Return true if both inputs are true.
inputs: A (value Boolean), B (value Boolean)
fields: OP = AND | OR
`{"type":"logic_operation","fields":{"OP":"AND"}}`

### logic_ternary
value. test ? if true ? if false ? — Check the condition in 'test'. If the condition is true, returns the 'if true' value; otherwise returns the 'if false' value.
inputs: ELSE (value), IF (value Boolean), THEN (value)
`{"type":"logic_ternary"}`

## lists

### lists_create_with
value:Array. create list with ? ? ? — Create a list with any number of items.
inputs: ADD0 (value), ADD1 (value), ADD2 (value)
`{"type":"lists_create_with","extraState":{"itemCount":3}}`

### lists_getIndex
value. in list ? get # ? — Returns the item at the specified position in a list.  #1 is the first item.
inputs: AT (value Number), VALUE (value Array)
fields: MODE = GET | GET_REMOVE | REMOVE; WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"lists_getIndex","fields":{"MODE":"GET","WHERE":"FROM_START"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":"list"}}}}}`

### lists_getSublist
value:Array. in list ? get sub-list from # ? to # ? — Creates a copy of the specified portion of a list.
inputs: AT1 (value Number), AT2 (value Number), LIST (value Array)
fields: WHERE1 = FIRST | FROM_END | FROM_START; WHERE2 = FROM_END | FROM_START | LAST
`{"type":"lists_getSublist","fields":{"WHERE1":"FROM_START","WHERE2":"FROM_START"},"inputs":{"LIST":{"block":{"type":"variables_get","fields":{"VAR":"list"}}}}}`

### lists_indexOf
value:Number. in list ? find first occurrence of item ? — Returns the index of the first/last occurrence of the item in the list. Returns 0 if item is not found.
inputs: FIND (value), VALUE (value Array)
fields: END = FIRST | LAST
`{"type":"lists_indexOf","fields":{"END":"FIRST"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":"list"}}}}}`

### lists_isEmpty
value:Boolean. ? is empty — Returns true if the list is empty.
inputs: VALUE (value String|Array)
`{"type":"lists_isEmpty"}`

### lists_length
value:Number. length of ? — Returns the length of a list.
inputs: VALUE (value String|Array)
`{"type":"lists_length"}`

### lists_repeat
value:Array. create list with item ? repeated ? times — Creates a list consisting of the given value repeated the specified number of times.
inputs: ITEM (value), NUM (value Number)
`{"type":"lists_repeat","inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":5}}}}}`

### lists_reverse
value:Array. reverse ? — Reverse a copy of a list.
inputs: LIST (value Array)
`{"type":"lists_reverse"}`

### lists_setIndex
statement. in list ? set # ? as ? — Sets the item at the specified position in a list.  #1 is the first item.
inputs: AT (value Number), LIST (value Array), TO (value)
fields: MODE = INSERT | SET; WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"lists_setIndex","fields":{"MODE":"SET","WHERE":"FROM_START"},"inputs":{"LIST":{"block":{"type":"variables_get","fields":{"VAR":"list"}}}}}`

### lists_sort
value:Array. sort numeric ascending ? — Sort a copy of a list.
inputs: LIST (value Array)
fields: DIRECTION = -1 | 1; TYPE = IGNORE_CASE | NUMERIC | TEXT
`{"type":"lists_sort","fields":{"TYPE":"NUMERIC","DIRECTION":"1"}}`

### lists_split
value:Array. make list from text ? delimiter ? — Split text into a list of texts, breaking at each delimiter.
inputs: DELIM (value String), INPUT (value String)
fields: MODE = JOIN | SPLIT
`{"type":"lists_split","extraState":{"mode":"SPLIT"},"fields":{"MODE":"SPLIT"},"inputs":{"DELIM":{"shadow":{"type":"text","fields":{"TEXT":","}}}}}`

### math_number
value:Number. 0 — A number.
`{"type":"math_number","fields":{"NUM":0}}`

### text
value:String. “ ” — A letter, word, or line of text.
`{"type":"text","fields":{"TEXT":""}}`

## math

### math_arithmetic
value:Number. ? + ? — Return the sum of the two numbers.
inputs: A (value Number), B (value Number)
fields: OP = ADD | DIVIDE | MINUS | MULTIPLY | POWER
`{"type":"math_arithmetic","fields":{"OP":"ADD"},"inputs":{"A":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"B":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### math_atan2
value:Number. atan2 of X: ? Y: ? — Return the arctangent of point (X, Y) in degrees from -180 to 180.
inputs: X (value Number), Y (value Number)
`{"type":"math_atan2","inputs":{"X":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"Y":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### math_constant
value:Number. π — Return one of the common constants: π (3.141…), e (2.718…), φ (1.618…), sqrt(2) (1.414…), sqrt(½) (0.707…), or ∞ (infinity).
fields: CONSTANT = E | GOLDEN_RATIO | INFINITY | PI | SQRT1_2 | SQRT2
`{"type":"math_constant","fields":{"CONSTANT":"PI"}}`

### math_constrain
value:Number. constrain ? low ? high ? — Constrain a number to be between the specified limits (inclusive).
inputs: HIGH (value Number), LOW (value Number), VALUE (value Number)
`{"type":"math_constrain","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":50}}},"LOW":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"HIGH":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### math_map
value:Number. map ? (? , ? → ? , ?) — Re-maps a number from one range to another. For example, map(value, 0, 1023, 0, 255) will scale an analog input to 8-bit PWM output.
inputs: FROM_HIGH (value Number), FROM_LOW (value Number), TO_HIGH (value Number), TO_LOW (value Number), VALUE (value Number)
`{"type":"math_map","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":512}}},"FROM_LOW":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"FROM_HIGH":{"shadow":{"type":"math_number","fields":{"NUM":1023}}},"TO_LOW":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"TO_HIGH":{"shadow":{"type":"math_number","fields":{"NUM":255}}}}}`

### math_modulo
value:Number. remainder of ? ÷ ? — Return the remainder from dividing the two numbers.
inputs: DIVIDEND (value Number), DIVISOR (value Number)
`{"type":"math_modulo","inputs":{"DIVIDEND":{"shadow":{"type":"math_number","fields":{"NUM":64}}},"DIVISOR":{"shadow":{"type":"math_number","fields":{"NUM":10}}}}}`

### math_number_property
value:Boolean. ? is even — Check if a number is an even, odd, prime, whole, positive, negative, or if it is divisible by certain number. Returns true or false.
inputs: NUMBER_TO_CHECK (value Number)
fields: PROPERTY = DIVISIBLE_BY | EVEN | NEGATIVE | ODD | POSITIVE | PRIME | WHOLE
`{"type":"math_number_property","extraState":"<mutation divisor_input=\"false\"></mutation>","fields":{"PROPERTY":"EVEN"},"inputs":{"NUMBER_TO_CHECK":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### math_on_list
value:Number. sum of list ? — Return the sum of all the numbers in the list.
inputs: LIST (value Array)
fields: OP = AVERAGE | MAX | MEDIAN | MIN | MODE | RANDOM | STD_DEV | SUM
`{"type":"math_on_list","extraState":"<mutation op=\"SUM\"></mutation>","fields":{"OP":"SUM"}}`

### math_random_float
value:Number. random fraction — Return a random fraction between 0.0 (inclusive) and 1.0 (exclusive).
`{"type":"math_random_float"}`

### math_random_int
value:Number. random integer from ? to ? — Return a random integer between the two specified limits, inclusive.
inputs: FROM (value Number), TO (value Number)
`{"type":"math_random_int","inputs":{"FROM":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"TO":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### math_round
value:Number. round ? — Round a number up or down.
inputs: NUM (value Number)
fields: OP = ROUND | ROUNDDOWN | ROUNDUP
`{"type":"math_round","fields":{"OP":"ROUND"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":3.1}}}}}`

### math_single
value:Number. square root ? — Return the square root of a number.
inputs: NUM (value Number)
fields: OP = ABS | EXP | LN | LOG10 | NEG | POW10 | ROOT
`{"type":"math_single","fields":{"OP":"ROOT"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":9}}}}}`

### math_trig
value:Number. sin ? — Return the sine of a degree (not radian).
inputs: NUM (value Number)
fields: OP = ACOS | ASIN | ATAN | COS | SIN | TAN
`{"type":"math_trig","fields":{"OP":"SIN"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":45}}}}}`

## text

### text_append
statement. to item append text ? — Append some text to variable "item".
inputs: TEXT (value)
`{"type":"text_append","fields":{"VAR":{"name":"item","type":""}},"inputs":{"TEXT":{"shadow":{"type":"text"}}}}`

### text_charAt
value:String. in text ? get letter # ? — Returns the letter at the specified position.  #1 is the first item.
inputs: AT (value Number), VALUE (value String)
fields: WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"text_charAt","extraState":"<mutation at=\"true\"></mutation>","fields":{"WHERE":"FROM_START"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":"text"}}}}}`

### text_count
value:Number. count ? in ? — Count how many times some text occurs within some other text.
inputs: SUB (value String), TEXT (value String)
`{"type":"text_count","inputs":{"SUB":{"shadow":{"type":"text"}},"TEXT":{"shadow":{"type":"text"}}}}`

### text_getSubstring
value:String. in text ? get substring from letter # ? to letter # ? — Returns a specified portion of the text.
inputs: AT1 (value Number), AT2 (value Number), STRING (value String)
fields: WHERE1 = FIRST | FROM_END | FROM_START; WHERE2 = FROM_END | FROM_START | LAST
`{"type":"text_getSubstring","extraState":"<mutation at1=\"true\" at2=\"true\"></mutation>","fields":{"WHERE1":"FROM_START","WHERE2":"FROM_START"},"inputs":{"STRING":{"block":{"type":"variables_get","fields":{"VAR":"text"}}}}}`

### text_indexOf
value:Number. in text ? find first occurrence of text ? — Returns the index of the first/last occurrence of the first text in the second text. Returns 0 if text is not found.
inputs: FIND (value String), VALUE (value String)
fields: END = FIRST | LAST
`{"type":"text_indexOf","fields":{"END":"FIRST"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":"text"}}},"FIND":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_isEmpty
value:Boolean. ? is empty — Returns true if the provided text is empty.
inputs: VALUE (value String|Array)
`{"type":"text_isEmpty","inputs":{"VALUE":{"shadow":{"type":"text","fields":{"TEXT":""}}}}}`

### text_join
value:String. create text with ? ? — Create a piece of text by joining together any number of items.
inputs: ADD0 (value), ADD1 (value)
`{"type":"text_join","extraState":{"itemCount":2}}`

### text_length
value:Number. length of ? — Returns the number of letters (including spaces) in the provided text.
inputs: VALUE (value String|Array)
`{"type":"text_length","inputs":{"VALUE":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_print
statement. print ? true newline — Show text in the serial monitor
inputs: TEXT (value)
`{"type":"text_print","fields":{"NEW_LINE":true},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_prompt_ext
value:String. prompt for text with message ? — Prompt for user for some text.
inputs: TEXT (value)
fields: TYPE = NUMBER | TEXT
`{"type":"text_prompt_ext","extraState":"<mutation type=\"TEXT\"></mutation>","fields":{"TYPE":"TEXT"},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_reverse
value:String. reverse ? — Reverses the order of the characters in the text.
inputs: TEXT (value String)
`{"type":"text_reverse","inputs":{"TEXT":{"shadow":{"type":"text"}}}}`

### text_to_number
value:Number. Text to Number ? Integer — Convert text to number (invalid input returns 0)
inputs: TEXT (value String)
fields: TYPE = FLOAT | INT
`{"type":"text_to_number","fields":{"TYPE":"INT"},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"123"}}}}}`

### to_string
value:String. To String ? — Convert number or boolean to string
inputs: VALUE (value Number|Boolean)
`{"type":"to_string","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":123}}}}}`

## txt

### txt_input_sensor
value:Number. Read Button I1 — Select sensor type and read input value (button/light gate returns 0 or 1, ultrasonic returns distance in cm)
fields: INPUT = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; SENSOR_TYPE = BUTTON | GATE | ULTRASONIC
`{"type":"txt_input_sensor","fields":{"SENSOR_TYPE":"BUTTON","INPUT":"1"}}`

### txt_motor_speed
statement. Output M1 Motor forward set speed 512 — Select an M port and component, then set motor speed or lamp brightness (0 to 512)
inputs: SPEED (value Number)
fields: COMPONENT = LAMP | MOTOR; DIRECTION = BACKWARD | FORWARD; MOTOR = 1 | 2 | 3 | 4
`{"type":"txt_motor_speed","fields":{"COMPONENT":"MOTOR","MOTOR":"1","DIRECTION":"FORWARD"},"inputs":{"SPEED":{"shadow":{"type":"math_number","fields":{"NUM":512}}}}}`

### txt_motor_stop
statement. Stop output M1 — Stop the selected M port output
fields: MOTOR = 1 | 2 | 3 | 4
`{"type":"txt_motor_stop","fields":{"MOTOR":"1"}}`

### txt_output
statement. Output O1 set ON — Set output on or off
fields: OUTPUT = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; STATE = OFF | ON
`{"type":"txt_output","fields":{"OUTPUT":"1","STATE":"ON"}}`

### txt_process
root. TXT Process: ? — Define one TXT process. The name is optional and only used for display or diagnostics.
inputs: DO (statements)
`{"type":"txt_process","fields":{"NAME":""}}`

### txt_setup
root. TXT Setup ? — Initialize the TXT Controller once and prepare shared hardware resources for all TXT processes.
inputs: DO (statements)
`{"type":"txt_setup"}`

### txt_stop_all
statement. Stop all motors and outputs — Stop all motors and turn off all outputs
`{"type":"txt_stop_all"}`

### txt_virtual_button_state
value:Number. read virtual button Create a button first — Returns 1 while the selected virtual button is pressed, otherwise 0.
fields: BUTTON_ID = __none__
`{"type":"txt_virtual_button_state","fields":{"BUTTON_ID":"__none__"}}`

### txt_wait
statement. Wait ? ms — Wait for the specified number of milliseconds
inputs: MS (value Number)
`{"type":"txt_wait","inputs":{"MS":{"shadow":{"type":"math_number","fields":{"NUM":1000}}}}}`

## cyberbrick_core

### variables_get
value. item — Returns the value of this variable.
`{"type":"variables_get","fields":{"VAR":{"name":"item","type":""}}}`

## variables

### variables_set
statement. set item to ? — Sets this variable to be equal to the input.
inputs: VALUE (value)
`{"type":"variables_set","fields":{"VAR":{"name":"item","type":""}}}`
